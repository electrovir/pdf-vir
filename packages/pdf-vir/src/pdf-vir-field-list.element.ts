import {assertWrap} from '@augment-vir/assert';
import {
    mergeDefinedProperties,
    pickObjectKeys,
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
    type HtmlInterpolation,
} from 'element-vir';
import {noUserSelect, ViraIcon, viraTheme} from 'vira';
import {pdfVirIcons} from './icons.js';
import {getPdfFormAssigneeColor, type PdfFormAssignee} from './pdf-form-assignee.js';
import {pdfFormCssVars} from './pdf-form-css-vars.js';
import {syncPdfFormFieldGroupSettings} from './pdf-form-field-group-settings.js';
import {getPdfFormFieldList, movePdfFormFields} from './pdf-form-field-list.js';
import {PdfFormFieldSelection, selectPdfFormFields} from './pdf-form-field-selection.js';
import {
    getPdfFormFieldGroups,
    pdfFormFieldConfig,
    type PdfFormField,
    type PdfFormFieldGroup,
} from './pdf-form-field.js';
import {defaultPdfVirFormFieldI18n} from './pdf-vir-form-field.element.js';
import {
    listenForRowKeyPress,
    renderRowActionButton,
    rowActionButtonStyles,
} from './row-action-button.js';

/**
 * Where a row dragged in {@link PdfVirFieldList} would land relative to the row or group under the
 * cursor.
 *
 * @category Internal
 */
export enum PdfFieldListDropPosition {
    Before = 'before',
    After = 'after',
    Inside = 'inside',
}

/** Stands in for a row key when dropping past the last row. */
const endDropKey = 'end';

function getGroupKey(groupId: string) {
    return `group-${groupId}`;
}

/**
 * The text {@link PdfVirFieldList} renders when its `i18n` input leaves an entry out.
 *
 * @category Internal
 */
export const defaultPdfVirFieldListI18n = {
    fieldListHeading: 'Fields',
    emptyFieldList: 'No fields on this page',
    renameGroup: 'Rename group',
    saveGroupName: 'Save group name',
    renameField: 'Rename field',
    saveFieldName: 'Save field name',
    ...pickObjectKeys(defaultPdfVirFormFieldI18n, [
        'fieldTypeLabels',
        'groupLabel',
    ]),
};

/**
 * Every piece of text {@link PdfVirFieldList} renders.
 *
 * @category Internal
 */
export type PdfVirFieldListI18n = typeof defaultPdfVirFieldListI18n;

/**
 * Lists one page's fields in the order of `fields`, with each group's fields nested under it, like
 * the layers panel of an image editor. Clicking a row (or pressing Enter or Space on it) selects
 * its field and clicking a group selects all of the group's fields on the page, with Shift adding
 * to the selection. Rows can be dragged to reorder them and to move checkboxes and circles into and
 * out of groups, and groups can be dragged and renamed. Fields can be renamed too, and a named
 * field's row shows its name in place of its type.
 *
 * Controlled: changes only emit `fieldsChange`, `selectedFieldIdsChange`, or
 * `selectedFieldsDelete`.
 *
 * @category Internal
 */
export const PdfVirFieldList = defineElement<
    {
        fields: ReadonlyArray<Readonly<PdfFormField>>;
        pageNumber: number;
        selectedFieldIds: ReadonlyArray<string>;
    } & PartialWithUndefined<{
        /** Shows each field's assignee color when given. */
        assignees: ReadonlyArray<Readonly<PdfFormAssignee>>;
        /** The consumer's own content for a field's row, shown after the field's name. */
        renderFieldDetail: (
            params: Readonly<{
                field: Readonly<PdfFormField>;
            }>,
        ) => HtmlInterpolation;
        i18n: Readonly<PartialWithUndefined<PdfVirFieldListI18n>>;
    }>
>()({
    tagName: 'pdf-vir-field-list',
    styles: css`
        :host {
            display: flex;
            flex-direction: column;
            gap: 4px;
            box-sizing: border-box;
            max-height: 100%;
            padding: 8px 0;
            border: 1px solid ${viraTheme.colors['vira-grey-behind-bg-decoration'].background.value};
            border-radius: 6px;
            background-color: ${viraTheme.colors['theme-default'].background.value};
            color: ${viraTheme.colors['theme-default'].foreground.value};
            font-size: 13px;
            ${noUserSelect}
        }

        .heading {
            font-weight: bold;
            padding: 0 8px;
        }

        .rows {
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-height: 0;
            overflow-y: auto;
        }

        .empty {
            padding: 0 8px;
            color: ${viraTheme.colors['vira-grey-foreground-placeholder'].foreground.value};
        }

        .row {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;
            min-height: 26px;
            padding: 0 8px;
            cursor: grab;

            &:hover {
                background-color: color-mix(
                    in srgb,
                    ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value} 8%,
                    transparent
                );
            }

            &.selected {
                background-color: color-mix(
                    in srgb,
                    ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value} 20%,
                    transparent
                );
            }

            & ${ViraIcon} {
                flex-shrink: 0;
            }

            &:focus-visible {
                outline: 2px solid
                    ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value};
                outline-offset: -2px;
            }
        }

        ${rowActionButtonStyles}

        .group {
            display: flex;
            flex-direction: column;
            gap: 2px;
            flex-shrink: 0;
            border: 1px dashed ${pdfFormCssVars['pdf-vir-group-color'].value};
            border-radius: 6px;
            background-color: color-mix(
                in srgb,
                ${pdfFormCssVars['pdf-vir-group-color'].value} 8%,
                transparent
            );

            & .member {
                margin-left: 16px;
            }
        }

        .group-header {
            font-weight: bold;
        }

        .name-input {
            flex-grow: 1;
            min-width: 0;
            font: inherit;
        }

        .label {
            flex-grow: 1;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .detail {
            /* Leaves the field's name at least half the room. */
            max-width: 50%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .required {
            color: ${pdfFormCssVars['pdf-vir-red-accent-color'].value};
        }

        .assignee-swatch {
            flex-shrink: 0;
            width: 8px;
            height: 8px;
            border-radius: 50%;
        }

        .end-drop-zone {
            flex-grow: 1;
            flex-shrink: 0;
            min-height: 16px;
        }

        .drop-before {
            box-shadow: inset 0 2px 0
                ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value};
        }

        .drop-after {
            box-shadow: inset 0 -2px 0 ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value};
        }

        .drop-inside {
            outline: 2px solid ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value};
        }
    `,
    events: {
        fieldsChange: defineElementEvent<PdfFormField[]>(),
        selectedFieldIdsChange: defineElementEvent<string[]>(),
        /** Delete or Backspace was pressed on a selected row. */
        selectedFieldsDelete: defineElementEvent<void>(),
    },
    state() {
        return {
            /** `groupId` is only set while a whole group is being dragged. */
            drag: undefined as
                | undefined
                | {
                      fieldIds: string[];
                      groupId: string | undefined;
                  },
            drop: undefined as
                | undefined
                | {
                      key: string;
                      position: PdfFieldListDropPosition;
                      target: PartialWithUndefined<{
                          beforeFieldId: string;
                          groupId: string;
                      }>;
                  },
            /**
             * The group or field whose name is being edited, with its unsaved name. `key` is the
             * field's id or the group's `getGroupKey`.
             */
            editing: undefined as
                | undefined
                | {
                      key: string;
                      name: string;
                  },
        };
    },
    render({inputs, state, updateState, dispatch, events}) {
        const i18n = mergeDefinedProperties(defaultPdfVirFieldListI18n, inputs.i18n);
        const entries = getPdfFormFieldList({
            fields: inputs.fields,
            pageNumber: inputs.pageNumber,
        });
        const canDragJoinGroup =
            !!state.drag &&
            !state.drag.groupId &&
            inputs.fields.some((field) => {
                return (
                    state.drag?.fieldIds.includes(field.id) &&
                    pdfFormFieldConfig[field.type].canGroup
                );
            });

        function selectFields(
            fieldIds: ReadonlyArray<string>,
            event: Readonly<MouseEvent | KeyboardEvent>,
        ) {
            dispatch(
                new events.selectedFieldIdsChange({
                    detail: selectPdfFormFields({
                        selectedFieldIds: inputs.selectedFieldIds,
                        fieldIds,
                        selection: event.shiftKey
                            ? PdfFormFieldSelection.Toggle
                            : PdfFormFieldSelection.Only,
                    }),
                }),
            );
        }

        /**
         * Selects like a click when Enter or Space is pressed on the row itself, and asks to delete
         * the selection when Delete or Backspace is pressed on a selected row.
         */
        function listenForRowKeys(fieldIds: ReadonlyArray<string>) {
            return listenForRowKeyPress((event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    selectFields(fieldIds, event);
                    return true;
                } else if (
                    (event.key === 'Delete' || event.key === 'Backspace') &&
                    fieldIds.every((id) => {
                        return inputs.selectedFieldIds.includes(id);
                    })
                ) {
                    dispatch(
                        new events.selectedFieldsDelete({
                            detail: undefined,
                        }),
                    );
                    return true;
                } else {
                    return false;
                }
            });
        }

        function getFirstFieldId(entryIndex: number) {
            const entry = entries[entryIndex];
            return entry && ('field' in entry ? entry.field.id : entry.members[0]?.id);
        }

        function finishEditing() {
            const editing = state.editing;
            updateState({
                editing: undefined,
            });
            if (!editing) {
                return;
            }
            const name = editing.name.trim();
            const member = getPdfFormFieldGroups(inputs.fields).find((group) => {
                return getGroupKey(group.id) === editing.key;
            })?.fields[0];
            const editedField = inputs.fields.find((field) => field.id === editing.key);

            if (member && (member.groupName || '') !== name) {
                dispatch(
                    new events.fieldsChange({
                        detail: syncPdfFormFieldGroupSettings({
                            fields: inputs.fields.map((field) => {
                                return field === member
                                    ? {
                                          ...field,
                                          groupName: name || undefined,
                                      }
                                    : field;
                            }),
                            sourceFieldIds: [member.id],
                        }),
                    }),
                );
            } else if (editedField && editedField.name !== name) {
                dispatch(
                    new events.fieldsChange({
                        detail: inputs.fields.map((field) => {
                            return field === editedField
                                ? {
                                      ...field,
                                      name,
                                  }
                                : field;
                        }),
                    }),
                );
            }
        }

        /**
         * Listens for a drag over a row. `getDrop` picks the drop from how far down the row the
         * cursor is, as a fraction of the row's height.
         */
        function listenForDragOver(getDrop: (fraction: number) => NonNullable<typeof state.drop>) {
            return listen('dragover', (event) => {
                if (!state.drag) {
                    return;
                }
                const rect = assertWrap
                    .instanceOf(event.currentTarget, HTMLElement)
                    .getBoundingClientRect();
                const drop = getDrop((event.clientY - rect.top) / rect.height);
                /* Canceling `dragover` is what allows a drop. */
                event.preventDefault();
                event.stopPropagation();
                if (drop.key !== state.drop?.key || drop.position !== state.drop.position) {
                    updateState({
                        drop,
                    });
                }
            });
        }

        function listenForDragStart(drag: NonNullable<typeof state.drag>) {
            return listen('dragstart', (event) => {
                event.stopPropagation();
                if (event.dataTransfer) {
                    event.dataTransfer.effectAllowed = 'move';
                    /* Firefox doesn't start a drag that carries no data. */
                    event.dataTransfer.setData('text/plain', '');
                }
                updateState({
                    drag,
                });
            });
        }

        function listenForDragEnd() {
            return listen('dragend', () => {
                updateState({
                    drag: undefined,
                    drop: undefined,
                });
            });
        }

        function getDropClass(key: string) {
            return state.drop?.key === key ? `drop-${state.drop.position}` : '';
        }

        function renderFieldRow({
            field,
            dropGroupId,
            getAfterFieldId,
            getRejectedDrop,
        }: Readonly<{
            field: Readonly<PdfFormField>;
            /** The group the row is nested in. */
            dropGroupId: string | undefined;
            getAfterFieldId: () => string | undefined;
            /** For a nested row, where to drop whatever can't join its group. */
            getRejectedDrop: (() => NonNullable<typeof state.drop>) | undefined;
        }>) {
            return html`
                <div
                    class="row has-row-action ${dropGroupId
                        ? 'member'
                        : ''} ${inputs.selectedFieldIds.includes(field.id)
                        ? 'selected'
                        : ''} ${state.editing?.key === field.id ? 'editing' : ''} ${getDropClass(
                        field.id,
                    )}"
                    draggable=${state.editing?.key === field.id ? 'false' : 'true'}
                    tabindex="0"
                    ${listen('click', (event) => {
                        selectFields([field.id], event);
                    })}
                    ${listenForRowKeys([field.id])}
                    ${listenForDragEnd()}
                    ${listenForDragStart({
                        fieldIds: [field.id],
                        groupId: undefined,
                    })}
                    ${listenForDragOver((fraction) => {
                        if (getRejectedDrop && !canDragJoinGroup) {
                            return getRejectedDrop();
                        }
                        return fraction < 0.5
                            ? {
                                  key: field.id,
                                  position: PdfFieldListDropPosition.Before,
                                  target: {
                                      beforeFieldId: field.id,
                                      groupId: dropGroupId,
                                  },
                              }
                            : {
                                  key: field.id,
                                  position: PdfFieldListDropPosition.After,
                                  target: {
                                      beforeFieldId: getAfterFieldId(),
                                      groupId: dropGroupId,
                                  },
                              };
                    })}
                >
                    <${ViraIcon.assign({
                        icon: pdfFormFieldConfig[field.type].icon,
                        fitContainer: true,
                    })}></${ViraIcon}>
                    ${field.isRequired
                        ? html`
                              <span class="required">*</span>
                          `
                        : nothing}
                    ${renderName({
                        key: field.id,
                        name: field.name,
                        placeholder: i18n.fieldTypeLabels[field.type],
                        renameLabel: i18n.renameField,
                    })}
                    ${inputs.renderFieldDetail
                        ? html`
                              <span class="detail">
                                  ${inputs.renderFieldDetail({
                                      field,
                                  })}
                              </span>
                          `
                        : nothing}
                    ${renderRenameButton({
                        key: field.id,
                        name: field.name,
                        renameLabel: i18n.renameField,
                        saveLabel: i18n.saveFieldName,
                    })}
                    ${inputs.assignees?.length
                        ? html`
                              <span
                                  class="assignee-swatch"
                                  style=${css`
                                      background-color: ${getPdfFormAssigneeColor({
                                          assignees: inputs.assignees,
                                          assigneeId: field.assigneeId,
                                      }).uiAccent};
                                  `}
                              ></span>
                          `
                        : nothing}
                </div>
            `;
        }

        /** A row's name, or the input that renames it while it is being edited. */
        function renderName({
            key,
            name,
            placeholder,
            renameLabel,
        }: Readonly<{
            key: string;
            name: string;
            /** Shown in place of a blank name. */
            placeholder: string;
            renameLabel: string;
        }>) {
            const editingName = state.editing?.key === key ? state.editing.name : undefined;

            return editingName == undefined
                ? html`
                      <span class="label">${name || placeholder}</span>
                  `
                : html`
                      <input
                          class="name-input"
                          .value=${editingName}
                          placeholder=${placeholder}
                          aria-label=${renameLabel}
                          ${onDomCreated((element) => {
                              const input = assertWrap.instanceOf(element, HTMLInputElement);
                              /* The input isn't attached to the page yet, so it can't take focus. */
                              queueMicrotask(() => {
                                  input.focus();
                                  input.select();
                              });
                          })}
                          ${listen('click', (event) => {
                              event.stopPropagation();
                          })}
                          ${listen('input', (event) => {
                              updateState({
                                  editing: {
                                      key,
                                      name: assertWrap.instanceOf(
                                          event.currentTarget,
                                          HTMLInputElement,
                                      ).value,
                                  },
                              });
                          })}
                          ${listen('keydown', (event) => {
                              if (event.key !== 'Enter' && event.key !== 'Escape') {
                                  return;
                              }
                              /* Keeps the row from also reading the key as a selection. */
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
                                  .instanceOf(event.currentTarget, HTMLInputElement)
                                  .closest<HTMLElement>('.row')
                                  ?.focus();
                          })}
                          ${listen('blur', finishEditing)}
                      />
                  `;
        }

        /** The pencil that starts renaming a row, which turns into a check that saves the name. */
        function renderRenameButton({
            key,
            name,
            renameLabel,
            saveLabel,
        }: Readonly<{
            key: string;
            name: string;
            renameLabel: string;
            saveLabel: string;
        }>) {
            const isEditing = state.editing?.key === key;

            return renderRowActionButton({
                icon: isEditing ? pdfVirIcons.saveSmall : pdfVirIcons.editSmall,
                label: isEditing ? saveLabel : renameLabel,
                onClick() {
                    finishEditing();
                    if (!isEditing) {
                        updateState({
                            editing: {
                                key,
                                name,
                            },
                        });
                    }
                },
            });
        }

        function renderGroup({
            group,
            members,
            entryIndex,
        }: Readonly<{
            group: Readonly<PdfFormFieldGroup>;
            members: ReadonlyArray<Readonly<PdfFormField>>;
            entryIndex: number;
        }>) {
            const groupKey = getGroupKey(group.id);
            const isEditing = state.editing?.key === groupKey;
            const memberIds = members.map((member) => member.id);
            const firstMemberId = memberIds[0];

            function getGroupDrop(isBefore: boolean) {
                return {
                    key: groupKey,
                    position: isBefore
                        ? PdfFieldListDropPosition.Before
                        : PdfFieldListDropPosition.After,
                    target: {
                        beforeFieldId: isBefore ? firstMemberId : getFirstFieldId(entryIndex + 1),
                    },
                };
            }

            return html`
                <div class="group ${getDropClass(groupKey)}">
                    <div
                        class="row has-row-action group-header ${memberIds.every((id) => {
                            return inputs.selectedFieldIds.includes(id);
                        })
                            ? 'selected'
                            : ''} ${isEditing ? 'editing' : ''}"
                        draggable=${isEditing ? 'false' : 'true'}
                        tabindex="0"
                        ${listen('click', (event) => {
                            selectFields(memberIds, event);
                        })}
                        ${listenForRowKeys(memberIds)}
                        ${listenForDragEnd()}
                        ${listenForDragStart({
                            fieldIds: memberIds,
                            groupId: group.id,
                        })}
                        ${listenForDragOver((fraction) => {
                            if (!canDragJoinGroup) {
                                return getGroupDrop(fraction < 0.5);
                            } else if (fraction < 0.25) {
                                return getGroupDrop(true);
                            } else {
                                return {
                                    key: groupKey,
                                    position: PdfFieldListDropPosition.Inside,
                                    target: {
                                        beforeFieldId: firstMemberId,
                                        groupId: group.id,
                                    },
                                };
                            }
                        })}
                    >
                        ${renderName({
                            key: groupKey,
                            name: group.name || '',
                            placeholder: i18n.groupLabel(group.groupNumber),
                            renameLabel: i18n.renameGroup,
                        })}
                        ${renderRenameButton({
                            key: groupKey,
                            name: group.name || '',
                            renameLabel: i18n.renameGroup,
                            saveLabel: i18n.saveGroupName,
                        })}
                    </div>
                    ${repeat(
                        members,
                        (member) => member.id,
                        (member, memberIndex) => {
                            return renderFieldRow({
                                field: member,
                                dropGroupId: group.id,
                                getAfterFieldId() {
                                    return (
                                        members[memberIndex + 1]?.id ||
                                        getFirstFieldId(entryIndex + 1)
                                    );
                                },
                                getRejectedDrop() {
                                    return getGroupDrop(false);
                                },
                            });
                        },
                    )}
                </div>
            `;
        }

        return html`
            <span class="heading">${i18n.fieldListHeading}</span>
            <div
                class="rows"
                ${listen('dragover', (event) => {
                    /* In a gap between rows, a drop still lands where the last row showed it would. */
                    if (state.drop) {
                        event.preventDefault();
                    }
                })}
                ${listen('drop', (event) => {
                    const drag = state.drag;
                    const drop = state.drop;
                    event.preventDefault();
                    event.stopPropagation();
                    updateState({
                        drag: undefined,
                        drop: undefined,
                    });
                    if (!drag || !drop) {
                        return;
                    }
                    dispatch(
                        new events.fieldsChange({
                            detail: movePdfFormFields({
                                fields: inputs.fields,
                                fieldIds: drag.fieldIds,
                                beforeFieldId: drop.target.beforeFieldId,
                                groupId: drag.groupId || drop.target.groupId,
                            }),
                        }),
                    );
                })}
                ${listen('dragleave', (event) => {
                    if (
                        state.drop &&
                        !(
                            event.relatedTarget instanceof Node &&
                            event.currentTarget instanceof Node &&
                            event.currentTarget.contains(event.relatedTarget)
                        )
                    ) {
                        updateState({
                            drop: undefined,
                        });
                    }
                })}
            >
                ${entries.length
                    ? repeat(
                          entries,
                          (entry) => {
                              return 'field' in entry
                                  ? entry.field.id
                                  : getGroupKey(entry.group.id);
                          },
                          (entry, entryIndex) => {
                              return 'field' in entry
                                  ? renderFieldRow({
                                        field: entry.field,
                                        dropGroupId: undefined,
                                        getAfterFieldId() {
                                            return getFirstFieldId(entryIndex + 1);
                                        },
                                        getRejectedDrop: undefined,
                                    })
                                  : renderGroup({
                                        group: entry.group,
                                        members: entry.members,
                                        entryIndex,
                                    });
                          },
                      )
                    : html`
                          <span class="empty">${i18n.emptyFieldList}</span>
                      `}
                <div
                    class="end-drop-zone ${getDropClass(endDropKey)}"
                    ${listenForDragOver(() => {
                        return {
                            key: endDropKey,
                            position: PdfFieldListDropPosition.Before,
                            target: {},
                        };
                    })}
                ></div>
            </div>
        `;
    },
});
