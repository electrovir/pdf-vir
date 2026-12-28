import {assertWrap} from '@augment-vir/assert';
import {
    mapObjectValues,
    mergeDefinedProperties,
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
    onDomRendered,
    type HtmlInterpolation,
} from 'element-vir';
import {
    noUserSelect,
    PopoverTrigger,
    tooltip,
    ViraCheckbox,
    ViraDropdown,
    ViraIcon,
    ViraInput,
    ViraInputType,
    viraShadows,
    viraTheme,
} from 'vira';
import {deleteButtonStyles, renderDeleteButton} from './delete-button.js';
import {pdfVirIcons} from './icons.js';
import {
    getPdfFormAssigneeColor,
    resolvePdfFormAssigneeColors,
    type PdfFormAssignee,
} from './pdf-form-assignee.js';
import {pdfFormCssVars} from './pdf-form-css-vars.js';
import {getPdfFormFieldGroupLabel} from './pdf-form-field-group-settings.js';
import {PdfFormFieldSelection} from './pdf-form-field-selection.js';
import {
    movePdfFormFieldBox,
    pdfFormFieldConfig,
    resizePdfFormFieldBox,
    type PdfFormField,
    type PdfFormFieldBox,
    type PdfFormFieldGroup,
} from './pdf-form-field.js';

/**
 * What a pointer pressed on a {@link PdfVirFormField} is doing.
 *
 * @category Internal
 */
export enum PdfFormFieldGesture {
    Move = 'move',
    Resize = 'resize',
}

/** The smallest a field can be resized to, in CSS pixels at the current zoom. */
const minFieldSizePx = 12;

/**
 * Below this `y` fraction there isn't room above the field for its toolbar, which would then be
 * clipped by the top of the viewer, so the toolbar goes below the field instead.
 */
const toolbarFlipThreshold = 0.05;

/** `ViraDropdown` option values must be strings, so this stands in for an unset `assigneeId`. */
const everyoneOptionValue = '';
/** Stands in for an unset `groupId`, like {@link everyoneOptionValue}. */
const noGroupOptionValue = '';
/** The hyphen keeps this from colliding with a `groupId`, since `randomString()` never makes one. */
const newGroupOptionValue = 'new-group';

/**
 * Every piece of text {@link PdfVirFormField} renders.
 *
 * @category Internal
 */
export type PdfVirFormFieldI18n = typeof defaultPdfVirFormFieldI18n;

/**
 * The text {@link PdfVirFormField} renders when its `i18n` input leaves an entry out.
 *
 * @category Internal
 */
export const defaultPdfVirFormFieldI18n = {
    required: 'Required?',
    /**
     * The group dropdown option for a checkbox or circle that isn't in a group of radio-button-like
     * fields.
     */
    noGroup: 'No group',
    /** The group dropdown option that puts the selected fields in a group of their own. */
    newGroup: 'New group',
    /** Shown in the group dropdown while the selected fields are in different groups. */
    groupPlaceholder: 'Group',
    /** Name of a group that hasn't been named, by the order its first field was placed in. */
    groupLabel(groupNumber: number) {
        return `Group ${groupNumber}`;
    },
    /** Labels the input for how many fields in a group can be checked at once. */
    groupMaxChecked: 'Max checked',
    delete: 'Delete',
    /**
     * Shown in the assignee dropdown while the selected fields have different assignees, or one
     * that is not in the `assignees` list.
     */
    assigneePlaceholder: 'Assignee',
    /** The assignee option for a field assigned to no one, which anyone can fill. */
    everyone: 'Everyone',
    /**
     * The name of each field type: drawn on its palette block, and standing in for the name of a
     * field that has none.
     */
    fieldTypeLabels: mapObjectValues(pdfFormFieldConfig, (type, config) => {
        return config.label;
    }),
};

/**
 * One draggable, resizable field on a page, as drawn by `PdfVirFormEditor`. Must be rendered
 * directly inside a positioned layer that exactly covers the page, since it positions itself and
 * measures drags against its parent element.
 *
 * Controlled: dragging, resizing, and the toolbar's controls only emit events. Nothing changes
 * until the new field is passed back in.
 *
 * @category Internal
 */
export const PdfVirFormField = defineElement<
    {
        field: Readonly<PdfFormField>;
        isSelected: boolean;
    } & PartialWithUndefined<{
        /**
         * Shows the toolbar and resize handle. Only one field of a multi-field selection shows
         * them.
         */
        showControls: boolean;
        /**
         * Every selected field, this one included, which the toolbar's controls change together. A
         * control shows a setting the fields don't share as unset. Omit when only this field is
         * selected.
         */
        selectedFields: ReadonlyArray<Readonly<PdfFormField>>;
        /**
         * The box around every selected field on this field's page, when several fields are
         * selected. The toolbar is placed against it instead of against this field.
         */
        selectionBox: Readonly<PdfFormFieldBox>;
        /**
         * Colors the field by its assignee and adds an assignee dropdown to its toolbar. Omit or
         * leave empty to draw every field in the default colors with no dropdown.
         */
        assignees: ReadonlyArray<Readonly<PdfFormAssignee>>;
        /** Every group in the form, from `getPdfFormFieldGroups`, for the group dropdown. */
        groups: ReadonlyArray<Readonly<PdfFormFieldGroup>>;
        /** The consumer's own controls, added to the toolbar before the delete button. */
        customControls: HtmlInterpolation;
        i18n: Readonly<PartialWithUndefined<PdfVirFormFieldI18n>>;
    }>
>()({
    tagName: 'pdf-vir-form-field',
    hostClasses: {
        'pdf-vir-form-field-selected'({inputs}) {
            return inputs.isSelected;
        },
        'pdf-vir-form-field-required'({inputs}) {
            return inputs.field.isRequired;
        },
        'pdf-vir-form-field-grouped'({inputs}) {
            return !!inputs.field.groupId && pdfFormFieldConfig[inputs.field.type].canGroup;
        },
        'pdf-vir-form-field-alt-pressed'({state}) {
            return state.isAltPressed;
        },
    },
    styles({hostClasses}) {
        return css`
            :host {
                position: absolute;
                box-sizing: border-box;
                display: flex;
                border: 1px solid
                    color-mix(
                        in srgb,
                        ${pdfFormCssVars['pdf-vir-field-accent-color'].value} 60%,
                        transparent
                    );
                background-color: color-mix(
                    in srgb,
                    ${pdfFormCssVars['pdf-vir-field-accent-color'].value} 12%,
                    transparent
                );
                color: ${pdfFormCssVars['pdf-vir-field-text-color'].value};
                cursor: move;
                /* Stops a touch drag from scrolling the viewer instead of moving the field. */
                touch-action: none;
                ${noUserSelect}
            }

            ${hostClasses['pdf-vir-form-field-selected'].selector} {
                z-index: 1;
                border: 2px solid ${pdfFormCssVars['pdf-vir-field-accent-color'].value};
                background-color: color-mix(
                    in srgb,
                    ${pdfFormCssVars['pdf-vir-field-accent-color'].value} 20%,
                    transparent
                );
            }

            ${hostClasses['pdf-vir-form-field-required'].selector} {
                border-color: ${pdfFormCssVars['pdf-vir-red-accent-color'].value};
            }

            ${hostClasses['pdf-vir-form-field-grouped'].selector} {
                border-style: dashed;
            }

            ${hostClasses['pdf-vir-form-field-alt-pressed'].selector} {
                cursor: copy;
            }

            .field {
                display: flex;
                justify-content: center;
                align-items: center;
                gap: 4px;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                padding: 0 4px;
                anchor-name: --pdf-vir-form-field;
                /* The selected border already marks the focused field. */
                outline: none;
            }

            .icon-wrapper {
                position: relative;
                display: flex;
                flex-shrink: 0;
                height: min(24px, 80%);
                aspect-ratio: 1;
            }

            .icon-wrapper ${ViraIcon} {
                width: 100%;
                height: 100%;
            }

            .field-name {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: 12px;
            }

            .required-marker {
                position: absolute;
                top: -0.5em;
                right: -0.6em;
                color: ${pdfFormCssVars['pdf-vir-red-accent-color'].value};
                font-weight: bold;
                font-size: 14px;
            }

            .toolbar {
                /*
                 * The toolbar is a popover so it lives in the top layer: a toolbar wider than the
                 * field no longer counts as page overflow, which would otherwise give the viewer a
                 * horizontal scrollbar.
                 */
                position: fixed;
                position-anchor: --pdf-vir-form-field;
                position-area: top span-right;
                /*
                 * The browser moves a toolbar without room back over its field, so give it the
                 * other sides to pick from. The widest comes first because the toolbar wraps into a
                 * tall column instead of running out of width.
                 */
                position-try:
                    most-width flip-block,
                    flip-inline,
                    flip-block flip-inline;
                /* Undo the popover UA styles that would center it in the viewport. */
                inset: auto;
                margin: 0 0 6px;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px 12px;
                /* Room for the focus outline Vira draws outside its inputs. */
                padding: 8px;
                box-sizing: border-box;
                /* Popovers default to overflow: auto, which scrolls instead of growing. */
                overflow: visible;
                background-color: ${viraTheme.colors['theme-default'].background.value};
                color: ${viraTheme.colors['theme-default'].foreground.value};
                border: 1px solid
                    ${viraTheme.colors['vira-grey-behind-bg-decoration'].background.value};
                border-radius: 6px;
                ${viraShadows.menuShadow}
                cursor: default;
                font-size: 14px;

                &.below {
                    position-area: bottom span-right;
                    margin: 6px 0 0;
                }

                &.on-selection {
                    position-anchor: --pdf-vir-form-selection;
                    /* Clears the selection border that the editor draws outside the box. */
                    margin: 0 0 10px;

                    &.below {
                        margin: 10px 0 0;
                    }
                }
            }

            .toolbar > * {
                white-space: nowrap;
            }

            ${deleteButtonStyles}

            .group-max-checked {
                width: 140px;
            }

            .selection-anchor {
                position: absolute;
                anchor-name: --pdf-vir-form-selection;
                pointer-events: none;
            }

            .resize-handle {
                position: absolute;
                right: -6px;
                bottom: -6px;
                width: 10px;
                height: 10px;
                border: 1px solid ${pdfFormCssVars['pdf-vir-page-background-color'].value};
                border-radius: 2px;
                background-color: ${pdfFormCssVars['pdf-vir-field-accent-color'].value};
                cursor: nwse-resize;
            }
        `;
    },
    events: {
        /** This field was moved or resized. */
        fieldChange: defineElementEvent<PdfFormField>(),
        /**
         * The toolbar changed a setting. The detail is each selected field that has the setting,
         * with its new value.
         */
        settingsChange: defineElementEvent<PdfFormField[]>(),
        /** A group was picked for the selected fields. `undefined` takes them out of any group. */
        groupIdChange: defineElementEvent<PdfFormField['groupId']>(),
        fieldSelect: defineElementEvent<PdfFormFieldSelection>(),
        /** Delete or Backspace was pressed on the field, or its toolbar's delete button was clicked. */
        fieldDelete: defineElementEvent<void>(),
        /**
         * Emitted in place of `fieldChange` on the first move of an Alt (Option) drag. The detail
         * is this field moved, and a copy of the field with a new id should be added where it was.
         */
        fieldDuplicate: defineElementEvent<PdfFormField>(),
    },
    state() {
        return {
            /** Shows that an Alt (Option) drag duplicates the field. */
            isAltPressed: false,
            /**
             * Bumped to rebuild the "Max checked" input, which is the only way to put back the
             * group's limit after it is cleared: `ViraInput` doesn't rewrite its text when its
             * `value` input is unchanged.
             */
            maxCheckedInputKey: 0,
            keyListeners: {
                current: undefined as undefined | AbortController,
            },
            gesture: {
                current: undefined as
                    | undefined
                    | {
                          type: PdfFormFieldGesture;
                          pointerId: number;
                          startX: number;
                          startY: number;
                          startBox: PdfFormFieldBox;
                          pageWidthPx: number;
                          pageHeightPx: number;
                          isDuplicating: boolean;
                          hasMoved: boolean;
                      },
            },
        };
    },
    init({state, updateState}) {
        const abortController = new AbortController();
        state.keyListeners.current = abortController;

        function updateAltPressed(event: Readonly<KeyboardEvent>) {
            updateState({
                isAltPressed: event.altKey,
            });
        }

        globalThis.addEventListener('keydown', updateAltPressed, {
            signal: abortController.signal,
        });
        globalThis.addEventListener('keyup', updateAltPressed, {
            signal: abortController.signal,
        });
        /* A key released while the window is in the background never sends its `keyup`. */
        globalThis.addEventListener(
            'blur',
            () => {
                updateState({
                    isAltPressed: false,
                });
            },
            {
                signal: abortController.signal,
            },
        );
    },
    cleanup({state}) {
        state.keyListeners.current?.abort();
    },
    render({inputs, state, host, updateState, dispatch, events}) {
        const i18n = mergeDefinedProperties(defaultPdfVirFormFieldI18n, inputs.i18n);
        const resolvedAssigneeColors = resolvePdfFormAssigneeColors(inputs.assignees || []);
        const fieldLabel = inputs.field.name || i18n.fieldTypeLabels[inputs.field.type];
        const selectedFields = inputs.selectedFields || [inputs.field];
        const fieldsThatCanGroup = selectedFields.filter((field) => {
            return pdfFormFieldConfig[field.type].canGroup;
        });
        const isAssigneeShared = selectedFields.every((field) => {
            return (
                (field.assigneeId || everyoneOptionValue) ===
                (inputs.field.assigneeId || everyoneOptionValue)
            );
        });
        const sharedGroupId = fieldsThatCanGroup.every((field) => {
            return (field.groupId || undefined) === (fieldsThatCanGroup[0]?.groupId || undefined);
        })
            ? fieldsThatCanGroup[0]?.groupId || noGroupOptionValue
            : undefined;
        const sharedGroup = sharedGroupId
            ? inputs.groups?.find((group) => group.id === sharedGroupId)
            : undefined;
        const isToolbarBelow = (inputs.selectionBox || inputs.field).y < toolbarFlipThreshold;

        function emitSettings(
            fields: ReadonlyArray<Readonly<PdfFormField>>,
            settings: Readonly<
                Partial<Pick<PdfFormField, 'assigneeId' | 'isRequired' | 'groupMaxChecked'>>
            >,
        ) {
            dispatch(
                new events.settingsChange({
                    detail: fields.map((field) => {
                        return {
                            ...field,
                            ...settings,
                        };
                    }),
                }),
            );
        }

        function startGesture(type: PdfFormFieldGesture, event: PointerEvent) {
            if (event.button !== 0) {
                return;
            }
            event.preventDefault();
            /* Keeps the resize handle's press from also starting a move. */
            event.stopPropagation();

            if (event.shiftKey && type === PdfFormFieldGesture.Move) {
                dispatch(
                    new events.fieldSelect({
                        detail: PdfFormFieldSelection.Toggle,
                    }),
                );
                return;
            }

            const pageRect = assertWrap.isDefined(host.parentElement).getBoundingClientRect();
            const target = assertWrap.instanceOf(event.currentTarget, Element);
            target.setPointerCapture(event.pointerId);
            state.gesture.current = {
                type,
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                startBox: {
                    x: inputs.field.x,
                    y: inputs.field.y,
                    width: inputs.field.width,
                    height: inputs.field.height,
                },
                pageWidthPx: pageRect.width,
                pageHeightPx: pageRect.height,
                isDuplicating: type === PdfFormFieldGesture.Move && event.altKey,
                hasMoved: false,
            };
            /*
             * Canceling the press above also cancels the focus that Delete and Backspace need. This
             * comes after the gesture is stored so that the focus listener leaves the selection to
             * the `Grab` below.
             */
            assertWrap.instanceOf(target.closest('.field'), HTMLElement).focus({
                preventScroll: true,
            });

            dispatch(
                new events.fieldSelect({
                    detail: PdfFormFieldSelection.Grab,
                }),
            );
        }

        function updateGesture(event: PointerEvent) {
            const gesture = state.gesture.current;
            if (!gesture || gesture.pointerId !== event.pointerId || !gesture.pageWidthPx) {
                return;
            }
            const deltaX = (event.clientX - gesture.startX) / gesture.pageWidthPx;
            const deltaY = (event.clientY - gesture.startY) / gesture.pageHeightPx;
            if (!deltaX && !deltaY) {
                return;
            }
            gesture.hasMoved = true;

            const gestureHandlers: Record<PdfFormFieldGesture, () => PdfFormFieldBox> = {
                [PdfFormFieldGesture.Move]() {
                    return movePdfFormFieldBox({
                        box: gesture.startBox,
                        deltaX,
                        deltaY,
                    });
                },
                [PdfFormFieldGesture.Resize]() {
                    return resizePdfFormFieldBox({
                        box: gesture.startBox,
                        deltaWidth: deltaX,
                        deltaHeight: deltaY,
                        minWidth: minFieldSizePx / gesture.pageWidthPx,
                        minHeight: minFieldSizePx / gesture.pageHeightPx,
                    });
                },
            };

            const newField = {
                ...inputs.field,
                ...gestureHandlers[gesture.type](),
            };

            if (gesture.isDuplicating) {
                gesture.isDuplicating = false;
                dispatch(
                    new events.fieldDuplicate({
                        detail: newField,
                    }),
                );
            } else {
                dispatch(
                    new events.fieldChange({
                        detail: newField,
                    }),
                );
            }
        }

        function endGesture(event: PointerEvent) {
            const gesture = state.gesture.current;
            if (gesture?.pointerId !== event.pointerId) {
                return;
            }
            state.gesture.current = undefined;
            /* A plain click on one field of a multi-field selection narrows the selection to it. */
            if (
                event.type === 'pointerup' &&
                gesture.type === PdfFormFieldGesture.Move &&
                !gesture.hasMoved
            ) {
                dispatch(
                    new events.fieldSelect({
                        detail: PdfFormFieldSelection.Only,
                    }),
                );
            }
        }

        host.style.left = `${inputs.field.x * 100}%`;
        host.style.top = `${inputs.field.y * 100}%`;
        host.style.width = `${inputs.field.width * 100}%`;
        host.style.height = `${inputs.field.height * 100}%`;

        if (inputs.assignees?.length) {
            const color = getPdfFormAssigneeColor({
                assignees: inputs.assignees,
                assigneeId: inputs.field.assigneeId,
            });
            host.style.setProperty(
                pdfFormCssVars['pdf-vir-field-accent-color'].name.cssText,
                color.accent.cssText,
            );
            host.style.setProperty(
                pdfFormCssVars['pdf-vir-field-text-color'].name.cssText,
                color.text.cssText,
            );
        } else {
            host.style.removeProperty(pdfFormCssVars['pdf-vir-field-accent-color'].name.cssText);
            host.style.removeProperty(pdfFormCssVars['pdf-vir-field-text-color'].name.cssText);
        }

        return html`
            <div
                class="field"
                role="group"
                aria-label=${fieldLabel}
                tabindex="0"
                ${tooltip(fieldLabel, {
                    trigger: inputs.isSelected ? false : PopoverTrigger.Hover,
                })}
                ${listen('focus', () => {
                    if (!inputs.isSelected && !state.gesture.current) {
                        dispatch(
                            new events.fieldSelect({
                                detail: PdfFormFieldSelection.Only,
                            }),
                        );
                    }
                })}
                ${listen('keydown', (event) => {
                    /* Keys pressed inside the toolbar's controls are theirs. */
                    if (
                        event.target === event.currentTarget &&
                        (event.key === 'Delete' || event.key === 'Backspace')
                    ) {
                        event.preventDefault();
                        dispatch(
                            new events.fieldDelete({
                                detail: undefined,
                            }),
                        );
                    }
                })}
                ${listen('pointerdown', (event) => {
                    startGesture(PdfFormFieldGesture.Move, event);
                })}
                ${listen('pointermove', (event) => {
                    if (event.altKey !== state.isAltPressed) {
                        updateState({
                            isAltPressed: event.altKey,
                        });
                    }
                    updateGesture(event);
                })}
                ${listen('pointerup', endGesture)}
                ${listen('pointercancel', endGesture)}
            >
                <div class="icon-wrapper">
                    <${ViraIcon.assign({
                        icon: pdfFormFieldConfig[inputs.field.type].icon,
                        fitContainer: true,
                    })}></${ViraIcon}>
                    ${inputs.field.isRequired
                        ? html`
                              <span class="required-marker">*</span>
                          `
                        : nothing}
                </div>
                ${inputs.field.name
                    ? html`
                          <span class="field-name">${inputs.field.name}</span>
                      `
                    : nothing}
                ${inputs.isSelected && inputs.showControls
                    ? html`
                          <div
                              class="toolbar ${isToolbarBelow ? 'below' : ''} ${inputs.selectionBox
                                  ? 'on-selection'
                                  : ''}"
                              popover="manual"
                              ${onDomRendered((element) => {
                                  /*
                                   * Reordering the fields moves this element, which closes its
                                   * popover. A quick reselect removes the toolbar before this runs.
                                   */
                                  if (element.isConnected && !element.matches(':popover-open')) {
                                      assertWrap.instanceOf(element, HTMLElement).showPopover();
                                  }
                              })}
                              ${listen('pointerdown', (event) => {
                                  event.stopPropagation();
                              })}
                          >
                              ${inputs.assignees?.length
                                  ? html`
                                        <${ViraDropdown.assign({
                                            options: [
                                                {
                                                    value: everyoneOptionValue,
                                                    label: i18n.everyone,
                                                    labelTemplate: html`
                                                        <span
                                                            style=${css`
                                                                color: ${viraTheme.colors[
                                                                    'vira-grey-foreground-placeholder'
                                                                ].foreground.value};
                                                            `}
                                                        >
                                                            ${i18n.everyone}
                                                        </span>
                                                    `,
                                                    icon: pdfVirIcons.everyoneDot,
                                                },
                                                ...inputs.assignees.map((assignee, index) => {
                                                    return {
                                                        value: assignee.id,
                                                        label: assignee.label,
                                                        icon: pdfVirIcons.assigneeDots[
                                                            assertWrap.isDefined(
                                                                resolvedAssigneeColors[index],
                                                            )
                                                        ],
                                                    };
                                                }),
                                            ],
                                            selected: isAssigneeShared
                                                ? [
                                                      inputs.field.assigneeId ||
                                                          everyoneOptionValue,
                                                  ]
                                                : [],
                                            placeholder: i18n.assigneePlaceholder,
                                        })}
                                            ${listen(
                                                ViraDropdown.events.selectedValuesChange,
                                                (event) => {
                                                    emitSettings(selectedFields, {
                                                        assigneeId: event.detail[0] || undefined,
                                                    });
                                                },
                                            )}
                                        ></${ViraDropdown}>
                                    `
                                  : nothing}
                              <${ViraCheckbox.assign({
                                  value: selectedFields.every((field) => field.isRequired),
                                  label: i18n.required,
                                  useHorizontalLabel: true,
                              })}
                                  ${listen(ViraCheckbox.events.valueChange, (event) => {
                                      emitSettings(selectedFields, {
                                          isRequired: event.detail,
                                      });
                                  })}
                              ></${ViraCheckbox}>
                              ${fieldsThatCanGroup.length
                                  ? html`
                                        <${ViraDropdown.assign({
                                            options: [
                                                {
                                                    value: noGroupOptionValue,
                                                    label: i18n.noGroup,
                                                },
                                                ...(inputs.groups || []).map((group) => {
                                                    return {
                                                        value: group.id,
                                                        label: getPdfFormFieldGroupLabel({
                                                            group,
                                                            i18n,
                                                        }),
                                                    };
                                                }),
                                                {
                                                    value: newGroupOptionValue,
                                                    label: i18n.newGroup,
                                                },
                                            ],
                                            selected:
                                                sharedGroupId == undefined
                                                    ? []
                                                    : [
                                                          sharedGroupId,
                                                      ],
                                            placeholder: i18n.groupPlaceholder,
                                        })}
                                            ${listen(
                                                ViraDropdown.events.selectedValuesChange,
                                                (event) => {
                                                    const selectedValue = event.detail[0] || '';
                                                    /* `ViraDropdown` emits even when its current option is picked again. */
                                                    if (selectedValue === sharedGroupId) {
                                                        return;
                                                    }
                                                    dispatch(
                                                        new events.groupIdChange({
                                                            detail:
                                                                selectedValue ===
                                                                newGroupOptionValue
                                                                    ? randomString()
                                                                    : selectedValue || undefined,
                                                        }),
                                                    );
                                                },
                                            )}
                                        ></${ViraDropdown}>
                                    `
                                  : nothing}
                              ${sharedGroup
                                  ? keyed(
                                        state.maxCheckedInputKey,
                                        html`
                                            <${ViraInput.assign({
                                                type: ViraInputType.Number,
                                                value: String(sharedGroup.maxChecked),
                                                allowedInputs: /\d/,
                                                suffix: i18n.groupMaxChecked,
                                                attributePassthrough: {
                                                    'aria-label': i18n.groupMaxChecked,
                                                },
                                            })}
                                                class="group-max-checked"
                                                ${listen(ViraInput.events.valueChange, (event) => {
                                                    const groupMaxChecked = Number(event.detail);
                                                    if (
                                                        Number.isInteger(groupMaxChecked) &&
                                                        groupMaxChecked >= 1
                                                    ) {
                                                        emitSettings(fieldsThatCanGroup, {
                                                            groupMaxChecked,
                                                        });
                                                    }
                                                })}
                                                ${listen('focusout', () => {
                                                    updateState({
                                                        maxCheckedInputKey:
                                                            state.maxCheckedInputKey + 1,
                                                    });
                                                })}
                                            ></${ViraInput}>
                                        `,
                                    )
                                  : nothing}
                              ${inputs.customControls ?? nothing}
                              ${renderDeleteButton({
                                  label: i18n.delete,
                                  onClick() {
                                      dispatch(
                                          new events.fieldDelete({
                                              detail: undefined,
                                          }),
                                      );
                                  },
                              })}
                          </div>
                          ${inputs.selectionBox
                              ? html`
                                    <div
                                        class="selection-anchor"
                                        style=${css`
                                            left: ${((inputs.selectionBox.x - inputs.field.x) /
                                                inputs.field.width) *
                                            100}%;
                                            top: ${((inputs.selectionBox.y - inputs.field.y) /
                                                inputs.field.height) *
                                            100}%;
                                            width: ${(inputs.selectionBox.width /
                                                inputs.field.width) *
                                            100}%;
                                            height: ${(inputs.selectionBox.height /
                                                inputs.field.height) *
                                            100}%;
                                        `}
                                    ></div>
                                `
                              : nothing}
                          <div
                              class="resize-handle"
                              ${listen('pointerdown', (event) => {
                                  startGesture(PdfFormFieldGesture.Resize, event);
                              })}
                          ></div>
                      `
                    : nothing}
            </div>
        `;
    },
});
