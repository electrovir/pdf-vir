import {assertWrap} from '@augment-vir/assert';
import {
    createArray,
    mergeDefinedProperties,
    randomString,
    type PartialWithUndefined,
} from '@augment-vir/common';
import {
    css,
    defineElement,
    defineElementEvent,
    html,
    listen,
    nothing,
    onDomCreated,
    repeat,
} from 'element-vir';
import {tooltip, ViraButton, ViraEmphasis, ViraInput, viraTheme, ViraThemeColorName} from 'vira';
import {deleteButtonStyles, renderDeleteButton} from './delete-button.js';
import {pdfVirIcons} from './icons.js';
import {
    getPdfFormAssigneeColorValues,
    pdfFormAssigneeColors,
    pickNewPdfFormAssigneeColor,
    resolvePdfFormAssigneeColors,
    type PdfFormAssignee,
    type PdfFormAssigneeColor,
} from './pdf-form-assignee.js';
import {
    listenForRowKeyPress,
    renderRowActionButton,
    rowActionButtonStyles,
} from './row-action-button.js';

/**
 * The text {@link PdfVirAssigneeList} renders when its `i18n` input leaves an entry out.
 *
 * @category Internal
 */
export const defaultPdfVirAssigneeListI18n = {
    /** Heading of the list that picks who newly placed fields are assigned to. */
    assignTo: 'Assign to',
    /** The list entry that places fields assigned to no one, which anyone can fill. */
    everyone: 'Everyone',
    addAssignee: 'Add signer',
    /**
     * Name given to a newly added assignee: its position in the list, or the next number that no
     * assignee is already named with.
     */
    newAssigneeLabel(assigneeNumber: number) {
        return `Signer ${assigneeNumber}`;
    },
    editAssignee: 'Edit signer',
    saveAssignee: 'Save signer',
    deleteAssignee: 'Remove signer',
    assigneeName: 'Signer name',
    assigneeColorLabels: {
        [ViraThemeColorName.blue]: 'Blue',
        [ViraThemeColorName.purple]: 'Purple',
        [ViraThemeColorName.green]: 'Green',
        [ViraThemeColorName.pink]: 'Pink',
        [ViraThemeColorName.teal]: 'Teal',
        [ViraThemeColorName.yellow]: 'Yellow',
    } satisfies Record<PdfFormAssigneeColor, string>,
};

/**
 * Every piece of text {@link PdfVirAssigneeList} renders.
 *
 * @category Internal
 */
export type PdfVirAssigneeListI18n = typeof defaultPdfVirAssigneeListI18n;

/**
 * The list of assignees in `PdfVirFormEditor`'s palette. Picks the active assignee (by clicking a
 * row or pressing Enter or Space on it), adds assignees, and edits an assignee's name and color
 * after the pencil button shown on hover or focus is clicked. The first entry, "Everyone", picks no
 * assignee.
 *
 * Controlled: changes only emit `assigneesChange` or `activeAssigneeChange`.
 *
 * @category Internal
 */
export const PdfVirAssigneeList = defineElement<
    {
        assignees: ReadonlyArray<Readonly<PdfFormAssignee>>;
    } & PartialWithUndefined<{
        activeAssigneeId: string;
        i18n: Readonly<PartialWithUndefined<PdfVirAssigneeListI18n>>;
    }>
>()({
    tagName: 'pdf-vir-assignee-list',
    styles: css`
        :host {
            display: flex;
            flex-direction: column;
            gap: 2px;
        }

        .heading {
            font-weight: bold;
            margin-bottom: 2px;
        }

        .add-button {
            align-self: flex-start;
        }

        .assignee-row {
            display: flex;
            align-items: center;
            gap: 6px;
            min-width: 0;
            min-height: 28px;
            padding: 0 6px 0 8px;
            border: 1px solid transparent;
            border-radius: 6px;
            cursor: pointer;

            &.active {
                border-color: ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value};
            }

            & ${ViraInput} {
                flex-grow: 1;
                min-width: 0;
            }

            &:focus-visible {
                outline: 2px solid
                    ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value};
            }
        }

        ${rowActionButtonStyles}
        ${deleteButtonStyles}

        .assignee-swatch {
            flex-shrink: 0;
            width: 12px;
            height: 12px;
            border-radius: 50%;
        }

        .assignee-name {
            flex-grow: 1;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;

            &.everyone {
                color: ${viraTheme.colors['vira-grey-foreground-placeholder'].foreground.value};
            }
        }

        .color-options {
            display: flex;
            align-items: center;
            gap: 4px;
            justify-content: space-between;
            padding: 0 6px;
        }

        .color-swatches {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
        }

        .color-option {
            box-sizing: border-box;
            width: 16px;
            height: 16px;
            padding: 0;
            border: 2px solid transparent;
            border-radius: 50%;
            background-clip: content-box;
            cursor: pointer;

            &.selected {
                border-color: ${viraTheme.colors['theme-default'].foreground.value};
            }
        }
    `,
    events: {
        assigneesChange: defineElementEvent<PdfFormAssignee[]>(),
        /** `undefined` when everyone is picked. */
        activeAssigneeChange: defineElementEvent<string | undefined>(),
    },
    state() {
        return {
            /** The assignee whose name and color are being edited, with its unsaved name. */
            editing: undefined as
                | undefined
                | {
                      assigneeId: string;
                      label: string;
                  },
        };
    },
    render({inputs, state, updateState, dispatch, events}) {
        const i18n = mergeDefinedProperties(defaultPdfVirAssigneeListI18n, inputs.i18n);
        const resolvedColors = resolvePdfFormAssigneeColors(inputs.assignees);

        function emitAssignees(newAssignees: PdfFormAssignee[]) {
            dispatch(
                new events.assigneesChange({
                    detail: newAssignees,
                }),
            );
        }

        /**
         * The assignees with the unsaved name filled in, unless it is blank. Every change starts
         * from these so that each one emits once, with the name included.
         */
        function getNamedAssignees() {
            return inputs.assignees.map((assignee) => {
                const editedLabel =
                    assignee.id === state.editing?.assigneeId ? state.editing.label.trim() : '';

                return editedLabel
                    ? {
                          ...assignee,
                          label: editedLabel,
                      }
                    : assignee;
            });
        }

        function selectAssignee(assigneeId: string | undefined) {
            dispatch(
                new events.activeAssigneeChange({
                    detail: assigneeId,
                }),
            );
        }

        function saveName() {
            const namedAssignees = getNamedAssignees();
            const isRenamed = namedAssignees.some((assignee, index) => {
                return assignee.label !== inputs.assignees[index]?.label;
            });
            if (isRenamed) {
                emitAssignees(namedAssignees);
            }
        }

        function finishEditing() {
            saveName();
            updateState({
                editing: undefined,
            });
        }

        /** Picks like a click when Enter or Space is pressed on the row itself. */
        function listenForRowKeys(assigneeId: string | undefined) {
            return listenForRowKeyPress((event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    finishEditing();
                    selectAssignee(assigneeId);
                    return true;
                } else {
                    return false;
                }
            });
        }

        function addAssignee() {
            const namedAssignees = getNamedAssignees();
            const labels = createArray(namedAssignees.length + 1, (index) => {
                return i18n.newAssigneeLabel(namedAssignees.length + 1 + index);
            });
            const newAssignee: PdfFormAssignee = {
                id: randomString(),
                label:
                    labels.find((label) => {
                        return !namedAssignees.some((assignee) => assignee.label === label);
                    }) || i18n.newAssigneeLabel(namedAssignees.length + 1),
                color: pickNewPdfFormAssigneeColor(namedAssignees),
            };
            updateState({
                editing: {
                    assigneeId: newAssignee.id,
                    label: newAssignee.label,
                },
            });
            emitAssignees([
                ...namedAssignees,
                newAssignee,
            ]);
            selectAssignee(newAssignee.id);
        }

        function renderEditOptions(
            assignee: Readonly<PdfFormAssignee>,
            selectedColor: PdfFormAssigneeColor,
        ) {
            return html`
                <div class="color-options">
                    <div class="color-swatches">
                        ${pdfFormAssigneeColors.map((color) => {
                            return html`
                                <button
                                    class="color-option ${color === selectedColor
                                        ? 'selected'
                                        : ''}"
                                    aria-label=${i18n.assigneeColorLabels[color]}
                                    aria-pressed=${color === selectedColor}
                                    ${tooltip(i18n.assigneeColorLabels[color])}
                                    style=${css`
                                        background-color: ${getPdfFormAssigneeColorValues(color)
                                            .uiAccent};
                                    `}
                                    ${listen('click', () => {
                                        emitAssignees(
                                            getNamedAssignees().map((namedAssignee) => {
                                                return namedAssignee.id === assignee.id
                                                    ? {
                                                          ...namedAssignee,
                                                          color,
                                                      }
                                                    : namedAssignee;
                                            }),
                                        );
                                    })}
                                ></button>
                            `;
                        })}
                    </div>
                    ${renderDeleteButton({
                        label: i18n.deleteAssignee,
                        onClick() {
                            updateState({
                                editing: undefined,
                            });
                            emitAssignees(
                                inputs.assignees.filter((existingAssignee) => {
                                    return existingAssignee.id !== assignee.id;
                                }),
                            );
                        },
                    })}
                </div>
            `;
        }

        return html`
            <span class="heading">${i18n.assignTo}</span>
            <div
                class="assignee-row ${inputs.activeAssigneeId == undefined ? 'active' : ''}"
                tabindex="0"
                ${listen('click', () => {
                    finishEditing();
                    selectAssignee(undefined);
                })}
                ${listenForRowKeys(undefined)}
            >
                <span
                    class="assignee-swatch"
                    style=${css`
                        background-color: ${viraTheme.colors['vira-grey-foreground-placeholder']
                            .foreground.value};
                    `}
                ></span>
                <span class="assignee-name everyone">${i18n.everyone}</span>
            </div>
            ${repeat(
                inputs.assignees,
                (assignee) => assignee.id,
                (assignee, index) => {
                    const color = assertWrap.isDefined(resolvedColors[index]);
                    const editingLabel =
                        state.editing?.assigneeId === assignee.id ? state.editing.label : undefined;

                    return html`
                        <div
                            class="assignee-row has-row-action ${assignee.id ===
                                inputs.activeAssigneeId && editingLabel == undefined
                                ? 'active'
                                : ''} ${editingLabel == undefined ? '' : 'editing'}"
                            tabindex="0"
                            ${listen('click', () => {
                                if (editingLabel == undefined) {
                                    finishEditing();
                                }
                                selectAssignee(assignee.id);
                            })}
                            ${listenForRowKeys(assignee.id)}
                        >
                            <span
                                class="assignee-swatch"
                                style=${css`
                                    background-color: ${getPdfFormAssigneeColorValues(color)
                                        .uiAccent};
                                `}
                            ></span>
                            ${editingLabel == undefined
                                ? html`
                                      <span class="assignee-name">${assignee.label}</span>
                                  `
                                : html`
                                      <${ViraInput.assign({
                                          value: editingLabel,
                                          placeholder: i18n.assigneeName,
                                          attributePassthrough: {
                                              'aria-label': i18n.assigneeName,
                                          },
                                      })}
                                          ${onDomCreated((element) => {
                                              const input =
                                                  element.shadowRoot?.querySelector('input');
                                              input?.focus();
                                              input?.select();
                                          })}
                                          ${listen(ViraInput.events.valueChange, (event) => {
                                              updateState({
                                                  editing: {
                                                      assigneeId: assignee.id,
                                                      label: event.detail,
                                                  },
                                              });
                                          })}
                                          ${listen('focusout', saveName)}
                                          ${listen('keydown', (event) => {
                                              if (event.key !== 'Enter' && event.key !== 'Escape') {
                                                  return;
                                              }
                                              /* Keeps the row from also reading the key as a pick. */
                                              event.stopPropagation();
                                              if (event.key === 'Enter') {
                                                  finishEditing();
                                              } else {
                                                  updateState({
                                                      editing: undefined,
                                                  });
                                              }
                                              /* The input is about to be removed, which would drop focus to the page. */
                                              assertWrap
                                                  .instanceOf(event.currentTarget, HTMLElement)
                                                  .closest<HTMLElement>('.assignee-row')
                                                  ?.focus();
                                          })}
                                      ></${ViraInput}>
                                  `}
                            ${renderRowActionButton({
                                icon:
                                    editingLabel == undefined
                                        ? pdfVirIcons.editSmall
                                        : pdfVirIcons.saveSmall,
                                label:
                                    editingLabel == undefined
                                        ? i18n.editAssignee
                                        : i18n.saveAssignee,
                                onClick() {
                                    finishEditing();
                                    if (editingLabel == undefined) {
                                        updateState({
                                            editing: {
                                                assigneeId: assignee.id,
                                                label: assignee.label,
                                            },
                                        });
                                        selectAssignee(assignee.id);
                                    }
                                },
                            })}
                        </div>
                        ${editingLabel == undefined ? nothing : renderEditOptions(assignee, color)}
                    `;
                },
            )}
            <${ViraButton.assign({
                text: i18n.addAssignee,
                icon: pdfVirIcons.add,
                buttonEmphasis: ViraEmphasis.Subtle,
            })}
                class="add-button"
                ${listen('click', addAssignee)}
            ></${ViraButton}>
        `;
    },
});
