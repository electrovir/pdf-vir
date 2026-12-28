import {assertWrap, check} from '@augment-vir/assert';
import {
    getObjectTypedEntries,
    getObjectTypedValues,
    mergeDefinedProperties,
    omitObjectKeys,
    randomString,
    type PartialWithUndefined,
} from '@augment-vir/common';
import {
    css,
    defineElement,
    defineElementEvent,
    html,
    keyed,
    listen,
    nothing,
    onDomCreated,
    repeat,
    type HtmlInterpolation,
} from 'element-vir';
import {
    noUserSelect,
    ViraButton,
    ViraColorVariant,
    ViraDropdown,
    ViraEmphasis,
    ViraIcon,
    ViraModal,
    viraShadows,
    viraTheme,
} from 'vira';
import {pdfVirIcons} from './icons.js';
import {type PagePointSize} from './page-layout.js';
import {getPdfFormAssigneeColor, type PdfFormAssignee} from './pdf-form-assignee.js';
import {pdfFormCssVars} from './pdf-form-css-vars.js';
import {buildPdfFormFieldGroupBoxCss} from './pdf-form-field-group-box.js';
import {
    getPdfFormFieldGroupLabel,
    setPdfFormFieldsGroup,
    syncPdfFormFieldGroupSettings,
} from './pdf-form-field-group-settings.js';
import {selectPdfFormFields} from './pdf-form-field-selection.js';
import {
    createPdfFormField,
    getPdfFormFieldBoxBounds,
    getPdfFormFieldGroups,
    movePdfFormFieldBoxes,
    pdfFormFieldConfig,
    PdfFormFieldType,
    type PdfFormField,
} from './pdf-form-field.js';
import {type PdfFormValues} from './pdf-form-value.js';
import {
    defaultPdfVirAssigneeListI18n,
    PdfVirAssigneeList,
} from './pdf-vir-assignee-list.element.js';
import {defaultPdfVirFieldListI18n, PdfVirFieldList} from './pdf-vir-field-list.element.js';
import {defaultPdfVirFormFieldI18n, PdfVirFormField} from './pdf-vir-form-field.element.js';
import {defaultPdfVirFormFillerI18n, PdfVirFormFiller} from './pdf-vir-form-filler.element.js';
import {
    PdfVir,
    readPdfScrollPosition,
    type PdfScrollPosition,
    type PdfVirInputs,
} from './pdf-vir.element.js';

/** `ViraDropdown` option values must be strings, so this stands in for previewing every field. */
const allSignersOptionValue = '';

/**
 * The text {@link PdfVirFormEditor} renders when its `i18n` input leaves an entry out.
 *
 * @category Internal
 */
export const defaultPdfVirFormEditorI18n = {
    clearAll: 'Clear all',
    preview: 'Preview',
    exitPreview: 'Back to editing',
    previewAs: 'Preview as',
    /** The "Preview as" option that shows every field, whoever it is assigned to. */
    previewAllSigners: 'All signers',
    cancel: 'Cancel',
    clearConfirmationTitle: 'Clear all fields?',
    /** Text of the confirmation modal for clearing all form fields. */
    clearConfirmationMessage(fieldCount: number) {
        return `This removes all ${fieldCount} field${fieldCount === 1 ? '' : 's'} you've added and cannot be undone.`;
    },
    ...defaultPdfVirFormFieldI18n,
    ...defaultPdfVirFieldListI18n,
    ...defaultPdfVirAssigneeListI18n,
    ...defaultPdfVirFormFillerI18n,
};

/**
 * Inputs for {@link PdfVirFormEditor}. Everything except `fields`, `assignees`, the `render*` hooks,
 * and `i18n` is passed straight through to the inner {@link PdfVir}.
 *
 * @category Internal
 */
export type PdfVirFormEditorInputs = Omit<PdfVirInputs, 'renderPageOverlay'> & {
    fields: ReadonlyArray<Readonly<PdfFormField>>;
} & PartialWithUndefined<{
        /**
         * Who fields can be assigned to. When given, the palette gets a list that picks the
         * assignee of newly placed fields and can add, rename, recolor, and remove assignees
         * through `assigneesChange`, which also carries the fields because removing an assignee
         * leaves theirs assigned to no one. Each field's toolbar gets a dropdown that reassigns it,
         * and fields are colored by assignee. Omit to place unassigned fields.
         */
        assignees: ReadonlyArray<Readonly<PdfFormAssignee>>;
        /**
         * Adds the consumer's own controls to the selected field's toolbar, such as a picker for
         * the data that fills the field. Store what they pick in each field's `customData`.
         */
        renderFieldControls: (params: Readonly<PdfVirFieldControlsParams>) => HtmlInterpolation;
        /**
         * Adds the consumer's own content to a field's row in the Fields list beside each page,
         * such as a label for the data that fills the field.
         */
        renderFieldListDetail: (
            params: Readonly<{
                field: Readonly<PdfFormField>;
            }>,
        ) => HtmlInterpolation;
        i18n: Readonly<PartialWithUndefined<PdfVirFormEditorI18n>>;
    }>;

/**
 * Params for `renderFieldControls` in {@link PdfVirFormEditorInputs}.
 *
 * @category Internal
 */
export type PdfVirFieldControlsParams = {
    /** Every selected field, which the toolbar's controls all change together. */
    fields: ReadonlyArray<Readonly<PdfFormField>>;
    /**
     * Swaps in the given fields, matched by `id`, and emits `fieldsChange`. Fields left out stay as
     * they are. A changed field's group settings (assignee, "Required?", and the group's name and
     * limit) are copied to the rest of its group.
     */
    updateFields: (changedFields: ReadonlyArray<Readonly<PdfFormField>>) => void;
};

/**
 * Detail of {@link PdfVirFormEditor}'s `assigneesChange` event.
 *
 * @category Internal
 */
export type PdfVirAssigneesChangeDetail = {
    assignees: PdfFormAssignee[];
    /** Every field, with the fields of a removed assignee unassigned. */
    fields: PdfFormField[];
};

/**
 * Every piece of text {@link PdfVirFormEditor} renders, so that a consumer can translate or reword
 * it through the `i18n` input.
 *
 * @category Internal
 */
export type PdfVirFormEditorI18n = typeof defaultPdfVirFormEditorI18n;

/**
 * A form template builder: drag fields from the palette onto the PDF, then move, resize, delete, or
 * mark them required. Shift clicking fields or dragging a box across a page with the mouse selects
 * several fields at once, which then move, duplicate, delete, and take toolbar changes together.
 * Alt (Option) dragging a placed field duplicates the selection, and Delete or Backspace removes
 * it. The Preview button swaps the editor for a {@link PdfVirFormFiller} of the same fields until
 * the user goes back to editing. Whatever is filled in during a preview stays in this element for
 * the next preview and is never emitted.
 *
 * Controlled: every edit only emits `fieldsChange` or `assigneesChange` with the full new lists.
 * Nothing changes on screen until those lists are passed back in as `fields` and `assignees`.
 *
 * Fills the width it is given. When that is narrow, it leaves out the Fields list beside each page,
 * and when it is narrower still, it moves the palette above the PDF.
 *
 * @category Main
 */
export const PdfVirFormEditor = defineElement<PdfVirFormEditorInputs>()({
    tagName: 'pdf-vir-form-editor',
    cssVars: {
        'pdf-vir-form-editor-palette-assignee-color':
            viraTheme.colors['vira-grey-foreground-header'].foreground.value,
    },
    styles({cssVars}) {
        return css`
            :host {
                display: flex;
                box-sizing: border-box;
                /* A size container ignores the width of its contents, so it needs one of its own. */
                container-type: inline-size;
                width: 100%;
                min-height: 0;
            }

            .layout {
                display: flex;
                flex-grow: 1;
                gap: 16px;
                min-width: 0;
                min-height: 0;
            }

            .palette {
                display: flex;
                flex-direction: column;
                gap: 8px;
                flex-shrink: 0;
                width: 160px;
            }

            .clear-all-button {
                align-self: center;
            }

            .palette-spacer {
                flex-grow: 1;
            }

            .palette-block {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 8px 12px;
                border: 1px solid
                    ${viraTheme.colors['vira-grey-behind-bg-decoration'].background.value};
                border-radius: 6px;
                background-color: ${viraTheme.colors['theme-default'].background.value};
                color: ${viraTheme.colors['theme-default'].foreground.value};
                cursor: grab;
                /* Stops a touch drag from scrolling the page instead of carrying the block. */
                touch-action: none;
                ${noUserSelect}

                &:hover {
                    border-color: ${viraTheme.colors['vira-blue-foreground-non-body'].foreground
                        .value};
                }
            }

            .palette.has-assignees .palette-block {
                border-left: 4px solid
                    ${cssVars['pdf-vir-form-editor-palette-assignee-color'].value};
            }

            ${PdfVirAssigneeList} {
                margin-bottom: 8px;
            }

            .clear-confirmation-message {
                margin: 0 0 16px;
                max-width: 400px;
            }

            .clear-confirmation-buttons {
                display: flex;
                justify-content: flex-end;
                gap: 8px;
            }

            .drag-ghost {
                position: fixed;
                z-index: 1000;
                transform: translate(-50%, -50%);
                pointer-events: none;
                cursor: grabbing;
                opacity: 0.85;
                ${viraShadows.menuShadow}
            }

            .page-sides {
                position: relative;
                flex-shrink: 0;
                width: 180px;
                overflow: hidden;
            }

            .page-side {
                position: absolute;
                left: 0;
                right: 0;
                display: flex;
                flex-direction: column;
            }

            ${PdfVir}, ${PdfVirFormFiller} {
                flex-grow: 1;
                min-width: 0;
                min-height: 0;
                /* Drop the viewer's default fixed size so it stretches to this host's size. */
                width: auto;
                height: auto;
            }

            @container (max-width: 760px) {
                .page-sides {
                    display: none;
                }
            }

            @container (max-width: 560px) {
                .layout {
                    flex-direction: column;
                    gap: 8px;
                }

                .palette {
                    flex-direction: row;
                    flex-wrap: wrap;
                    align-items: center;
                    width: auto;
                }

                .palette-block {
                    gap: 4px;
                    padding: 4px 8px;
                }

                .palette-spacer {
                    display: none;
                }

                ${PdfVirAssigneeList} {
                    width: 100%;
                    margin-bottom: 0;
                }
            }
        `;
    },
    events: {
        fieldsChange: defineElementEvent<PdfFormField[]>(),
        /** Save both: `fields` differs from the current fields when an assignee was removed. */
        assigneesChange: defineElementEvent<PdfVirAssigneesChangeDetail>(),
    },
    state() {
        return {
            /**
             * Changes each time this element is inserted, which resets this state. Keying the
             * template on it rebuilds the contents too, so that every `onDomCreated` runs again.
             */
            mountKey: randomString(),
            /** The last id is the field that shows the selection's toolbar. */
            selectedFieldIds: [] as string[],
            /** The selection box being dragged across a page, in fractions of that page. */
            marquee: undefined as
                | undefined
                | {
                      pageNumber: number;
                      pointerId: number;
                      startX: number;
                      startY: number;
                      endX: number;
                      endY: number;
                      /** Kept selected regardless of the box, from a Shift drag. */
                      baseSelectedFieldIds: string[];
                  },
            /**
             * Wrapped so that picking "Everyone", an `assigneeId` of `undefined`, differs from
             * picking nothing yet. Falls back to the first assignee while unset or no longer in
             * `assignees`.
             */
            activeAssignee: undefined as
                | undefined
                | {
                      assigneeId: string | undefined;
                  },
            isClearConfirmationOpen: false,
            isPreviewing: false,
            /** Where the document was scrolled when the preview was last opened or closed. */
            viewerScrollPosition: undefined as undefined | PdfScrollPosition,
            /**
             * What was filled in while previewing. Kept between previews but never emitted, so none
             * of it reaches the consumer.
             */
            preview: {
                values: {} as PdfFormValues,
                assigneeId: undefined as undefined | string,
                signerName: undefined as undefined | string,
            },
            paletteDrag: undefined as
                | undefined
                | {
                      type: PdfFormFieldType;
                      clientX: number;
                      clientY: number;
                  },
            editViewer: {
                current: undefined as undefined | (typeof PdfVir)['InstanceType'],
            },
            previewFiller: {
                current: undefined as undefined | (typeof PdfVirFormFiller)['InstanceType'],
            },
            paletteDragListeners: {
                current: undefined as undefined | AbortController,
            },
            outsideClickListener: {
                current: undefined as undefined | AbortController,
            },
            /**
             * The drop target layer for each page that has been mounted. A page that scrolls out of
             * the viewer's window is unmounted, leaving its entry here disconnected until the page
             * mounts again and replaces it.
             */
            pageLayers: {
                /** Keyed by page number, which object keys turn into a string. */
                current: {} as Record<string, HTMLElement>,
            },
            /** Kept apart from `pageLayers` because a page's size can arrive after its layer mounts. */
            pageSizes: {
                current: {} as Record<number, PagePointSize | undefined>,
            },
            /** The mounted pages, each of which gets a field list beside it. */
            pageSidePageNumbers: [] as number[],
            /**
             * Where each mounted page sits beside the viewer, relative to the `.page-sides` column,
             * so that each page's field list lines up with its page. Kept out of the reactive state
             * because it changes on every scroll frame, so it is written straight to the field
             * lists' wrappers instead of re-rendering.
             */
            pageSidePositions: {
                current: [] as {
                    pageNumber: number;
                    top: number;
                    height: number;
                }[],
            },
            pageSideColumn: {
                current: undefined as undefined | HTMLElement,
            },
            /** Set on every render so that the scroll and resize listeners use the latest one. */
            measurePageSides: {
                /** Lines each field list back up with its page. */
                current: undefined as undefined | (() => void),
            },
            pageSideFrame: {
                current: undefined as undefined | number,
            },
            pageLayerResizeObserver: {
                current: undefined as undefined | ResizeObserver,
            },
            viewerScrollListener: {
                current: undefined as undefined | AbortController,
            },
        };
    },
    render({inputs, state, updateState, dispatch, events, cssVars}) {
        const i18n = mergeDefinedProperties(defaultPdfVirFormEditorI18n, inputs.i18n);
        const assignees = inputs.assignees || [];
        /** The inputs that both the edit viewer and the preview filler take as they are. */
        const viewerInputs = omitObjectKeys(inputs, [
            'fields',
            'assignees',
            'renderFieldControls',
            'renderFieldListDetail',
            'i18n',
        ]);
        const activeAssigneeId =
            state.activeAssignee &&
            (state.activeAssignee.assigneeId == undefined ||
                assignees.some((assignee) => assignee.id === state.activeAssignee?.assigneeId))
                ? state.activeAssignee.assigneeId
                : assignees[0]?.id;

        const selectedFields = inputs.fields.filter((field) => {
            return state.selectedFieldIds.includes(field.id);
        });
        const groups = getPdfFormFieldGroups(inputs.fields);
        const controlsFieldId = state.selectedFieldIds.findLast((id) => {
            return selectedFields.some((field) => field.id === id);
        });

        /** Previewing as a since removed assignee falls back to previewing every field. */
        const previewAssigneeId = assignees.some(
            (assignee) => assignee.id === state.preview.assigneeId,
        )
            ? state.preview.assigneeId
            : undefined;

        function emitFields(fields: PdfFormField[]) {
            dispatch(
                new events.fieldsChange({
                    detail: fields,
                }),
            );
        }

        function updateFields(changedFields: ReadonlyArray<Readonly<PdfFormField>>) {
            emitFields(
                syncPdfFormFieldGroupSettings({
                    fields: inputs.fields.map((field) => {
                        return (
                            changedFields.find((changedField) => changedField.id === field.id) ||
                            field
                        );
                    }),
                    sourceFieldIds: changedFields.map((field) => field.id),
                }),
            );
        }

        function getVisiblePageLayers() {
            return getObjectTypedEntries(state.pageLayers.current)
                .map(
                    ([
                        pageNumber,
                        element,
                    ]) => {
                        return {
                            pageNumber: Number(pageNumber),
                            isConnected: element.isConnected,
                            rect: element.getBoundingClientRect(),
                        };
                    },
                )
                .filter((layer) => {
                    return layer.isConnected && layer.rect.width && layer.rect.height;
                });
        }

        /** Measures on the next frame, at most once per frame. */
        state.measurePageSides.current = () => {
            if (state.pageSideFrame.current != undefined) {
                return;
            }
            state.pageSideFrame.current = requestAnimationFrame(() => {
                state.pageSideFrame.current = undefined;
                const column = state.pageSideColumn.current;
                if (!column?.isConnected) {
                    return;
                }
                const columnTop = column.getBoundingClientRect().top;
                state.pageSidePositions.current = getVisiblePageLayers().map((layer) => {
                    return {
                        pageNumber: layer.pageNumber,
                        top: layer.rect.top - columnTop,
                        height: layer.rect.height,
                    };
                });
                const pageNumbers = state.pageSidePositions.current.map(
                    (position) => position.pageNumber,
                );

                if (check.jsonEquals(pageNumbers, state.pageSidePageNumbers)) {
                    column.querySelectorAll<HTMLElement>('.page-side').forEach((pageSide) => {
                        const position = state.pageSidePositions.current.find((entry) => {
                            return String(entry.pageNumber) === pageSide.dataset.pageNumber;
                        });
                        if (position) {
                            pageSide.style.top = `${position.top}px`;
                            pageSide.style.height = `${position.height}px`;
                        }
                    });
                } else {
                    updateState({
                        pageSidePageNumbers: pageNumbers,
                    });
                }
            });
        };

        function findPageLayerAt({
            clientX,
            clientY,
        }: Readonly<{
            clientX: number;
            clientY: number;
        }>) {
            return getVisiblePageLayers().find((layer) => {
                return (
                    clientX >= layer.rect.left &&
                    clientX <= layer.rect.right &&
                    clientY >= layer.rect.top &&
                    clientY <= layer.rect.bottom
                );
            });
        }

        function dropField({
            type,
            clientX,
            clientY,
        }: Readonly<{
            type: PdfFormFieldType;
            clientX: number;
            clientY: number;
        }>) {
            const target = findPageLayerAt({
                clientX,
                clientY,
            });
            if (!target) {
                return;
            }

            const newField = createPdfFormField({
                type,
                pageNumber: target.pageNumber,
                pageSize: state.pageSizes.current[target.pageNumber],
                centerX: (clientX - target.rect.left) / target.rect.width,
                centerY: (clientY - target.rect.top) / target.rect.height,
                assigneeId: activeAssigneeId,
            });
            emitFields([
                ...inputs.fields,
                newField,
            ]);
            updateState({
                selectedFieldIds: [newField.id],
            });
        }

        /**
         * Started from both `pointerdown` and `mousedown` because Safari gives the press that
         * follows a native `<select>` popup no `pointerdown` at all: the popup eats the release
         * that would have ended the previous pointer, so the next press arrives as a lone
         * `mousedown`. Whichever of the two comes first wins and the other is ignored.
         */
        function startPaletteDrag(type: PdfFormFieldType, event: Readonly<MouseEvent>) {
            if (event.button !== 0) {
                return;
            }
            /* Canceling this is what stops Safari from reading the drag as a text selection. */
            event.preventDefault();
            if (state.paletteDrag) {
                return;
            }

            const abortController = new AbortController();
            state.paletteDragListeners.current = abortController;

            function endDrag(endEvent: Readonly<MouseEvent>, enableDrop: boolean) {
                abortController.abort();
                state.paletteDragListeners.current = undefined;
                updateState({
                    paletteDrag: undefined,
                });
                if (enableDrop) {
                    dropField({
                        type,
                        clientX: endEvent.clientX,
                        clientY: endEvent.clientY,
                    });
                }
            }

            /*
             * The moves land on whatever is under the cursor rather than on the block, so they are
             * tracked from the window. Pointer capture is not an option: the Safari press above has
             * no pointer to capture.
             */
            window.addEventListener(
                'pointermove',
                (moveEvent) => {
                    updateState({
                        paletteDrag: {
                            type,
                            clientX: moveEvent.clientX,
                            clientY: moveEvent.clientY,
                        },
                    });
                },
                {
                    signal: abortController.signal,
                },
            );
            window.addEventListener(
                'pointerup',
                (upEvent) => {
                    endDrag(upEvent, true);
                },
                {
                    signal: abortController.signal,
                },
            );
            window.addEventListener(
                'pointercancel',
                (cancelEvent) => {
                    endDrag(cancelEvent, false);
                },
                {
                    signal: abortController.signal,
                },
            );

            updateState({
                paletteDrag: {
                    type,
                    clientX: event.clientX,
                    clientY: event.clientY,
                },
            });
        }

        /**
         * Applies the move or resize of one field. A move shifts the whole selection when that
         * field is part of it, while a resize stays on that field alone.
         */
        function applyFieldChange(changedField: Readonly<PdfFormField>) {
            const previousField = selectedFields.find((field) => field.id === changedField.id);
            if (!previousField) {
                return inputs.fields.map((field) => {
                    return field.id === changedField.id ? changedField : field;
                });
            }

            const movedFields = movePdfFormFieldBoxes({
                boxes: selectedFields.map((field) => {
                    return field === previousField
                        ? {
                              ...changedField,
                              x: previousField.x,
                              y: previousField.y,
                          }
                        : field;
                }),
                deltaX: changedField.x - previousField.x,
                deltaY: changedField.y - previousField.y,
            });

            return inputs.fields.map((field) => {
                return movedFields.find((movedField) => movedField.id === field.id) || field;
            });
        }

        function deleteSelectedFields() {
            if (!selectedFields.length) {
                return;
            }
            emitFields(
                inputs.fields.filter((field) => {
                    return !selectedFields.includes(field);
                }),
            );
            updateState({
                selectedFieldIds: [],
            });
        }

        function readPagePoint(event: Readonly<PointerEvent>, layer: Readonly<HTMLElement>) {
            const rect = layer.getBoundingClientRect();
            return {
                x: (event.clientX - rect.left) / rect.width,
                y: (event.clientY - rect.top) / rect.height,
            };
        }

        function updateMarquee(event: Readonly<PointerEvent>, layer: Readonly<HTMLElement>) {
            const marquee = state.marquee;
            if (marquee?.pointerId !== event.pointerId) {
                return;
            } else if (!event.buttons) {
                /* A page unmounted while the box is dragged across it never gets the release. */
                updateState({
                    marquee: undefined,
                });
                return;
            }
            const end = readPagePoint(event, layer);
            const left = Math.min(marquee.startX, end.x);
            const right = Math.max(marquee.startX, end.x);
            const top = Math.min(marquee.startY, end.y);
            const bottom = Math.max(marquee.startY, end.y);

            const touchedIds = inputs.fields
                .filter((field) => {
                    return (
                        field.pageNumber === marquee.pageNumber &&
                        field.x < right &&
                        field.x + field.width > left &&
                        field.y < bottom &&
                        field.y + field.height > top
                    );
                })
                .map((field) => field.id);

            updateState({
                marquee: {
                    ...marquee,
                    endX: end.x,
                    endY: end.y,
                },
                selectedFieldIds: [
                    ...marquee.baseSelectedFieldIds.filter((id) => !touchedIds.includes(id)),
                    ...touchedIds,
                ],
            });
        }

        /** Only exists while several fields are selected, so a lone field keeps its own border. */
        function getSelectionBox(pageNumber: number) {
            const pageFields = selectedFields.filter((field) => field.pageNumber === pageNumber);
            return selectedFields.length > 1 && pageFields.length
                ? getPdfFormFieldBoxBounds(pageFields)
                : undefined;
        }

        function renderSelectionBorder(pageNumber: number) {
            const selectionBox = getSelectionBox(pageNumber);
            if (!selectionBox) {
                return nothing;
            }

            return html`
                <div
                    style=${css`
                        position: absolute;
                        z-index: 1;
                        left: ${selectionBox.x * 100}%;
                        top: ${selectionBox.y * 100}%;
                        width: ${selectionBox.width * 100}%;
                        height: ${selectionBox.height * 100}%;
                        outline: 2px dotted ${pdfFormCssVars['pdf-vir-field-accent-color'].value};
                        outline-offset: 4px;
                        pointer-events: none;
                    `}
                ></div>
            `;
        }

        /**
         * Draws a labeled box behind each group's fields on the page, so that grouped fields can be
         * told apart without selecting them.
         */
        function renderGroupBoxes(pageNumber: number) {
            return groups.map((group) => {
                const boxCss = buildPdfFormFieldGroupBoxCss({
                    fields: group.fields,
                    pageNumber,
                });
                if (!boxCss) {
                    return nothing;
                }
                const isGroupSelected = group.fields.some((field) => {
                    return selectedFields.includes(field);
                });

                return html`
                    <div
                        style=${css`
                            ${boxCss}
                            border: ${isGroupSelected ? 2 : 1}px solid
                                ${pdfFormCssVars['pdf-vir-group-color'].value};
                            background-color: color-mix(
                                in srgb,
                                ${pdfFormCssVars['pdf-vir-group-color'].value} 10%,
                                transparent
                            );
                        `}
                    >
                        <span
                            style=${css`
                                position: absolute;
                                bottom: 100%;
                                left: -1px;
                                padding: 0 4px;
                                border-radius: 3px 3px 0 0;
                                background-color: ${pdfFormCssVars['pdf-vir-group-color'].value};
                                color: ${pdfFormCssVars['pdf-vir-page-background-color'].value};
                                font-size: 11px;
                                white-space: nowrap;
                            `}
                        >
                            ${getPdfFormFieldGroupLabel({
                                group,
                                i18n,
                            })}
                        </span>
                    </div>
                `;
            });
        }

        function renderMarquee(pageNumber: number) {
            const marquee = state.marquee;
            if (marquee?.pageNumber !== pageNumber) {
                return nothing;
            }

            return html`
                <div
                    style=${css`
                        position: absolute;
                        left: ${Math.min(marquee.startX, marquee.endX) * 100}%;
                        top: ${Math.min(marquee.startY, marquee.endY) * 100}%;
                        width: ${Math.abs(marquee.endX - marquee.startX) * 100}%;
                        height: ${Math.abs(marquee.endY - marquee.startY) * 100}%;
                        box-sizing: border-box;
                        border: 1px solid ${pdfFormCssVars['pdf-vir-field-accent-color'].value};
                        background-color: color-mix(
                            in srgb,
                            ${pdfFormCssVars['pdf-vir-field-accent-color'].value} 12%,
                            transparent
                        );
                        pointer-events: none;
                    `}
                ></div>
            `;
        }

        function renderPaletteBlock(type: PdfFormFieldType) {
            return html`
                <${ViraIcon.assign({
                    icon: pdfFormFieldConfig[type].icon,
                })}></${ViraIcon}>
                ${i18n.fieldTypeLabels[type]}
            `;
        }

        /**
         * Draws the field that dropping will place, at its size on the page under the cursor. Off
         * the pages it takes the size it would have on the first visible page, and before any page
         * has rendered it falls back to the palette block.
         */
        function renderDragGhost(
            drag: Readonly<{
                type: PdfFormFieldType;
                clientX: number;
                clientY: number;
            }>,
        ) {
            const sizingLayer = findPageLayerAt(drag) || getVisiblePageLayers()[0];

            if (!sizingLayer) {
                return html`
                    <div
                        class="palette-block drag-ghost"
                        style=${css`
                            left: ${drag.clientX}px;
                            top: ${drag.clientY}px;
                        `}
                    >
                        ${renderPaletteBlock(drag.type)}
                    </div>
                `;
            }

            const ghostField = createPdfFormField({
                type: drag.type,
                pageNumber: sizingLayer.pageNumber,
                pageSize: state.pageSizes.current[sizingLayer.pageNumber],
                centerX: 0.5,
                centerY: 0.5,
                assigneeId: activeAssigneeId,
            });

            return html`
                <div
                    class="drag-ghost"
                    style=${css`
                        left: ${drag.clientX}px;
                        top: ${drag.clientY}px;
                        width: ${ghostField.width * sizingLayer.rect.width}px;
                        height: ${ghostField.height * sizingLayer.rect.height}px;
                    `}
                >
                    <${PdfVirFormField.assign({
                        field: {
                            ...ghostField,
                            x: 0,
                            y: 0,
                            width: 1,
                            height: 1,
                        },
                        isSelected: false,
                        assignees,
                        i18n,
                    })}></${PdfVirFormField}>
                </div>
            `;
        }

        function renderPreviewSidebar() {
            return html`
                <${ViraButton.assign({
                    text: i18n.exitPreview,
                    icon: pdfVirIcons.edit,
                })}
                    ${listen('click', () => {
                        const previewViewer = state.previewFiller.current?.shadowRoot.querySelector(
                            PdfVir.tagName,
                        );
                        updateState({
                            isPreviewing: false,
                            viewerScrollPosition:
                                previewViewer instanceof PdfVir
                                    ? readPdfScrollPosition({
                                          element: previewViewer,
                                      }) || state.viewerScrollPosition
                                    : state.viewerScrollPosition,
                        });
                    })}
                ></${ViraButton}>
                ${assignees.length
                    ? html`
                          <${ViraDropdown.assign({
                              label: i18n.previewAs,
                              options: [
                                  {
                                      value: allSignersOptionValue,
                                      label: i18n.previewAllSigners,
                                  },
                                  ...assignees.map((assignee) => {
                                      return {
                                          value: assignee.id,
                                          label: assignee.label,
                                      };
                                  }),
                              ],
                              selected: [
                                  previewAssigneeId || allSignersOptionValue,
                              ],
                          })}
                              ${listen(ViraDropdown.events.selectedValuesChange, (event) => {
                                  updateState({
                                      preview: {
                                          ...state.preview,
                                          assigneeId: event.detail[0] || undefined,
                                      },
                                  });
                              })}
                          ></${ViraDropdown}>
                      `
                    : nothing}
            `;
        }

        function renderPreviewFiller() {
            return html`
                <${PdfVirFormFiller.assign({
                    ...viewerInputs,
                    fields: inputs.fields,
                    values: state.preview.values,
                    adoptedSignerName: state.preview.signerName,
                    assigneeId: previewAssigneeId,
                    initialScrollPosition:
                        state.viewerScrollPosition || inputs.initialScrollPosition,
                    i18n,
                })}
                    ${onDomCreated((element) => {
                        state.previewFiller.current = assertWrap.instanceOf(
                            element,
                            PdfVirFormFiller,
                        );
                    })}
                    ${listen(PdfVirFormFiller.events.valuesChange, (event) => {
                        updateState({
                            preview: {
                                ...state.preview,
                                values: event.detail.values,
                            },
                        });
                    })}
                    ${listen(PdfVirFormFiller.events.signerNameAdopt, (event) => {
                        updateState({
                            preview: {
                                ...state.preview,
                                signerName: event.detail,
                            },
                        });
                    })}
                ></${PdfVirFormFiller}>
            `;
        }

        function renderEditSidebar() {
            return html`
                <${ViraButton.assign({
                    text: i18n.preview,
                    icon: pdfVirIcons.preview,
                    isDisabled: !inputs.fields.length,
                })}
                    ${listen('click', () => {
                        if (!inputs.fields.length) {
                            return;
                        }
                        updateState({
                            selectedFieldIds: [],
                            isPreviewing: true,
                            viewerScrollPosition: state.editViewer.current
                                ? readPdfScrollPosition({
                                      element: state.editViewer.current,
                                  }) || state.viewerScrollPosition
                                : state.viewerScrollPosition,
                        });
                    })}
                ></${ViraButton}>
                ${inputs.assignees
                    ? html`
                          <${PdfVirAssigneeList.assign({
                              assignees: inputs.assignees,
                              activeAssigneeId,
                              i18n,
                          })}
                              ${listen(PdfVirAssigneeList.events.assigneesChange, (event) => {
                                  const remainingIds = event.detail.map((assignee) => assignee.id);
                                  const orphanedFields = inputs.fields.filter((field) => {
                                      return (
                                          !!field.assigneeId &&
                                          assignees.some(
                                              (assignee) => assignee.id === field.assigneeId,
                                          ) &&
                                          !remainingIds.includes(field.assigneeId)
                                      );
                                  });

                                  dispatch(
                                      new events.assigneesChange({
                                          detail: {
                                              assignees: event.detail,
                                              fields: inputs.fields.map((field) => {
                                                  return orphanedFields.includes(field)
                                                      ? omitObjectKeys(field, [
                                                            'assigneeId',
                                                        ])
                                                      : field;
                                              }),
                                          },
                                      }),
                                  );
                              })}
                              ${listen(PdfVirAssigneeList.events.activeAssigneeChange, (event) => {
                                  updateState({
                                      activeAssignee: {
                                          assigneeId: event.detail,
                                      },
                                  });
                              })}
                          ></${PdfVirAssigneeList}>
                      `
                    : nothing}
                ${getObjectTypedValues(PdfFormFieldType).map((type) => {
                    return html`
                        <div
                            class="palette-block"
                            ${listen('pointerdown', (event) => {
                                startPaletteDrag(type, event);
                            })}
                            ${listen('mousedown', (event) => {
                                startPaletteDrag(type, event);
                            })}
                        >
                            ${renderPaletteBlock(type)}
                        </div>
                    `;
                })}
                <div class="palette-spacer"></div>
                <${ViraButton.assign({
                    text: i18n.clearAll,
                    icon: pdfVirIcons.trash,
                    color: ViraColorVariant.Danger,
                    buttonEmphasis: ViraEmphasis.Subtle,
                    isDisabled: !inputs.fields.length,
                })}
                    class="clear-all-button"
                    ${listen('click', () => {
                        if (!inputs.fields.length) {
                            return;
                        }
                        updateState({
                            isClearConfirmationOpen: true,
                        });
                    })}
                ></${ViraButton}>
            `;
        }

        function renderEditViewer() {
            return html`
                <${PdfVir.assign({
                    ...viewerInputs,
                    initialScrollPosition:
                        state.viewerScrollPosition || inputs.initialScrollPosition,
                    renderPageOverlay({pageNumber, pageSize}) {
                        state.pageSizes.current[pageNumber] = pageSize;
                        return html`
                            <div
                                tabindex="-1"
                                style=${css`
                                    position: absolute;
                                    inset: 0;
                                    outline: none;
                                    ${noUserSelect}
                                `}
                                ${onDomCreated((element) => {
                                    const layer = assertWrap.instanceOf(element, HTMLElement);
                                    const oldLayer = state.pageLayers.current[pageNumber];
                                    if (oldLayer) {
                                        state.pageLayerResizeObserver.current?.unobserve(oldLayer);
                                    }
                                    state.pageLayers.current[pageNumber] = layer;
                                    state.pageLayerResizeObserver.current?.observe(layer);
                                })}
                                ${listen('pointerdown', (event) => {
                                    /* Touch presses are left alone so they can still scroll and pinch. */
                                    if (event.button !== 0 || event.pointerType === 'touch') {
                                        return;
                                    }
                                    const layer = assertWrap.instanceOf(
                                        event.currentTarget,
                                        HTMLElement,
                                    );
                                    layer.setPointerCapture(event.pointerId);
                                    const start = readPagePoint(event, layer);
                                    const baseSelectedFieldIds = event.shiftKey
                                        ? state.selectedFieldIds
                                        : [];
                                    updateState({
                                        marquee: {
                                            pageNumber,
                                            pointerId: event.pointerId,
                                            startX: start.x,
                                            startY: start.y,
                                            endX: start.x,
                                            endY: start.y,
                                            baseSelectedFieldIds,
                                        },
                                        selectedFieldIds: baseSelectedFieldIds,
                                    });
                                })}
                                ${listen('pointermove', (event) => {
                                    updateMarquee(
                                        event,
                                        assertWrap.instanceOf(event.currentTarget, HTMLElement),
                                    );
                                })}
                                ${listen('pointerup', (event) => {
                                    if (state.marquee?.pointerId === event.pointerId) {
                                        updateState({
                                            marquee: undefined,
                                        });
                                    }
                                })}
                                ${listen('pointercancel', (event) => {
                                    if (state.marquee?.pointerId === event.pointerId) {
                                        updateState({
                                            marquee: undefined,
                                        });
                                    }
                                })}
                                ${listen('keydown', (event) => {
                                    /* Keys pressed on a field are handled by its `fieldDelete`. */
                                    if (
                                        event.target === event.currentTarget &&
                                        (event.key === 'Delete' || event.key === 'Backspace')
                                    ) {
                                        event.preventDefault();
                                        deleteSelectedFields();
                                    }
                                })}
                            >
                                ${renderGroupBoxes(pageNumber)}
                                ${repeat(
                                    inputs.fields.filter((field) => {
                                        return field.pageNumber === pageNumber;
                                    }),
                                    (field) => field.id,
                                    (field) => {
                                        return html`
                                            <${PdfVirFormField.assign({
                                                field,
                                                isSelected: selectedFields.includes(field),
                                                showControls: field.id === controlsFieldId,
                                                selectedFields:
                                                    field.id === controlsFieldId
                                                        ? selectedFields
                                                        : undefined,
                                                selectionBox:
                                                    field.id === controlsFieldId
                                                        ? getSelectionBox(pageNumber)
                                                        : undefined,
                                                assignees,
                                                groups,
                                                customControls:
                                                    field.id === controlsFieldId &&
                                                    inputs.renderFieldControls
                                                        ? inputs.renderFieldControls({
                                                              fields: selectedFields,
                                                              updateFields,
                                                          })
                                                        : undefined,
                                                i18n,
                                            })}
                                                ${listen(
                                                    PdfVirFormField.events.fieldChange,
                                                    (event) => {
                                                        emitFields(applyFieldChange(event.detail));
                                                    },
                                                )}
                                                ${listen(
                                                    PdfVirFormField.events.settingsChange,
                                                    (event) => {
                                                        updateFields(event.detail);
                                                    },
                                                )}
                                                ${listen(
                                                    PdfVirFormField.events.groupIdChange,
                                                    (event) => {
                                                        emitFields(
                                                            setPdfFormFieldsGroup({
                                                                fields: inputs.fields,
                                                                fieldIds: [
                                                                    /* A new group takes the settings of the first. */
                                                                    field.id,
                                                                    ...state.selectedFieldIds,
                                                                ],
                                                                groupId: event.detail,
                                                            }),
                                                        );
                                                    },
                                                )}
                                                ${listen(
                                                    PdfVirFormField.events.fieldDuplicate,
                                                    (event) => {
                                                        const originals = selectedFields.includes(
                                                            field,
                                                        )
                                                            ? selectedFields
                                                            : [field];
                                                        emitFields([
                                                            ...applyFieldChange(event.detail),
                                                            ...originals.map((original) => {
                                                                return {
                                                                    ...original,
                                                                    id: randomString(),
                                                                    customData: structuredClone(
                                                                        original.customData,
                                                                    ),
                                                                };
                                                            }),
                                                        ]);
                                                    },
                                                )}
                                                ${listen(
                                                    PdfVirFormField.events.fieldSelect,
                                                    (event) => {
                                                        updateState({
                                                            selectedFieldIds: selectPdfFormFields({
                                                                selectedFieldIds:
                                                                    state.selectedFieldIds,
                                                                fieldIds: [field.id],
                                                                selection: event.detail,
                                                            }),
                                                        });
                                                    },
                                                )}
                                                ${listen(
                                                    PdfVirFormField.events.fieldDelete,
                                                    deleteSelectedFields,
                                                )}
                                            ></${PdfVirFormField}>
                                        `;
                                    },
                                )}
                                ${renderSelectionBorder(pageNumber)} ${renderMarquee(pageNumber)}
                            </div>
                        `;
                    },
                })}
                    ${onDomCreated((element) => {
                        state.editViewer.current = assertWrap.instanceOf(element, PdfVir);
                        state.viewerScrollListener.current?.abort();
                        const abortController = new AbortController();
                        state.viewerScrollListener.current = abortController;
                        /* `scroll` doesn't leave the viewer's shadow root, so listen inside it. */
                        state.editViewer.current.shadowRoot.addEventListener(
                            'scroll',
                            () => {
                                state.measurePageSides.current?.();
                            },
                            {
                                capture: true,
                                signal: abortController.signal,
                            },
                        );
                    })}
                ></${PdfVir}>
                <div
                    class="page-sides"
                    ${onDomCreated((element) => {
                        state.pageSideColumn.current = assertWrap.instanceOf(element, HTMLElement);
                        state.measurePageSides.current?.();
                    })}
                >
                    ${repeat(
                        state.pageSidePageNumbers,
                        (pageNumber) => pageNumber,
                        (pageNumber) => {
                            const position = state.pageSidePositions.current.find((entry) => {
                                return entry.pageNumber === pageNumber;
                            });
                            return html`
                                <div
                                    class="page-side"
                                    data-page-number=${pageNumber}
                                    style=${css`
                                        top: ${position?.top ?? 0}px;
                                        height: ${position?.height ?? 0}px;
                                    `}
                                >
                                    <${PdfVirFieldList.assign({
                                        fields: inputs.fields,
                                        pageNumber,
                                        selectedFieldIds: state.selectedFieldIds,
                                        assignees,
                                        renderFieldDetail: inputs.renderFieldListDetail,
                                        i18n,
                                    })}
                                        ${listen(PdfVirFieldList.events.fieldsChange, (event) => {
                                            emitFields(event.detail);
                                        })}
                                        ${listen(
                                            PdfVirFieldList.events.selectedFieldIdsChange,
                                            (event) => {
                                                updateState({
                                                    selectedFieldIds: event.detail,
                                                });
                                            },
                                        )}
                                        ${listen(
                                            PdfVirFieldList.events.selectedFieldsDelete,
                                            () => {
                                                deleteSelectedFields();
                                            },
                                        )}
                                    ></${PdfVirFieldList}>
                                </div>
                            `;
                        },
                    )}
                </div>
            `;
        }

        return keyed(
            state.mountKey,
            html`
                <div class="layout">
                    <div
                        class="palette ${assignees.length ? 'has-assignees' : ''}"
                        style=${css`
                            ${cssVars['pdf-vir-form-editor-palette-assignee-color']
                                .name}: ${getPdfFormAssigneeColor({
                                assignees,
                                assigneeId: activeAssigneeId,
                            }).uiAccent};
                        `}
                    >
                        ${state.isPreviewing ? renderPreviewSidebar() : renderEditSidebar()}
                    </div>
                    ${state.isPreviewing ? renderPreviewFiller() : renderEditViewer()}
                </div>
                ${state.paletteDrag ? renderDragGhost(state.paletteDrag) : nothing}
                <${ViraModal.assign({
                    open: state.isClearConfirmationOpen,
                    modalTitle: i18n.clearConfirmationTitle,
                })}
                    ${listen(ViraModal.events.modalClose, () => {
                        updateState({
                            isClearConfirmationOpen: false,
                        });
                    })}
                >
                    <p class="clear-confirmation-message">
                        ${i18n.clearConfirmationMessage(inputs.fields.length)}
                    </p>
                    <div class="clear-confirmation-buttons">
                        <${ViraButton.assign({
                            text: i18n.cancel,
                            buttonEmphasis: ViraEmphasis.Subtle,
                        })}
                            ${listen('click', () => {
                                updateState({
                                    isClearConfirmationOpen: false,
                                });
                            })}
                        ></${ViraButton}>
                        <${ViraButton.assign({
                            text: i18n.clearAll,
                            icon: pdfVirIcons.trash,
                            color: ViraColorVariant.Danger,
                        })}
                            ${listen('click', () => {
                                emitFields([]);
                                updateState({
                                    selectedFieldIds: [],
                                    isClearConfirmationOpen: false,
                                });
                            })}
                        ></${ViraButton}>
                    </div>
                </${ViraModal}>
            `,
        );
    },
    init({state, updateState}) {
        /* Catches pages mounting, zooming, and the viewer resizing, none of which scroll. */
        state.pageLayerResizeObserver.current = new ResizeObserver(() => {
            state.measurePageSides.current?.();
        });
        const abortController = new AbortController();
        state.outsideClickListener.current = abortController;
        /**
         * Listens on the window so that a press anywhere on the page, even outside this element,
         * deselects. Fields, page layers, and field lists manage the selection themselves, so
         * presses on them are left alone.
         */
        window.addEventListener(
            'pointerdown',
            (event) => {
                const pageLayers = getObjectTypedValues(state.pageLayers.current);
                if (
                    state.selectedFieldIds.length &&
                    !event.composedPath().some((target) => {
                        return (
                            target instanceof HTMLElement &&
                            (target.tagName === PdfVirFormField.tagName.toUpperCase() ||
                                target.tagName === PdfVirFieldList.tagName.toUpperCase() ||
                                pageLayers.includes(target))
                        );
                    })
                ) {
                    updateState({
                        selectedFieldIds: [],
                    });
                }
            },
            {
                signal: abortController.signal,
            },
        );
    },
    cleanup({state}) {
        state.paletteDragListeners.current?.abort();
        state.outsideClickListener.current?.abort();
        state.viewerScrollListener.current?.abort();
        state.pageLayerResizeObserver.current?.disconnect();
        if (state.pageSideFrame.current != undefined) {
            cancelAnimationFrame(state.pageSideFrame.current);
        }
    },
});
