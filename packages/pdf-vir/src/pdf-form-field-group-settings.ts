import {pdfFormFieldConfig, type PdfFormField, type PdfFormFieldGroup} from './pdf-form-field.js';

/**
 * The settings that every field in a group shares.
 *
 * @category Internal
 */
export function pickPdfFormFieldGroupSettings(field: Readonly<PdfFormField>) {
    return {
        assigneeId: field.assigneeId,
        isRequired: field.isRequired,
        groupMaxChecked: field.groupMaxChecked,
        groupName: field.groupName,
    };
}

/**
 * Copies settings across each group so that every field in it matches: each group takes the
 * settings of its first field listed in `sourceFieldIds`. Groups without one are left alone.
 *
 * @category Internal
 */
export function syncPdfFormFieldGroupSettings({
    fields,
    sourceFieldIds,
}: Readonly<{
    fields: ReadonlyArray<Readonly<PdfFormField>>;
    sourceFieldIds: ReadonlyArray<string>;
}>): PdfFormField[] {
    const sourceFields = sourceFieldIds.flatMap((id) => {
        const sourceField = fields.find((field) => field.id === id);
        return sourceField?.groupId && pdfFormFieldConfig[sourceField.type].canGroup
            ? [sourceField]
            : [];
    });

    return fields.map((field) => {
        const sourceField = pdfFormFieldConfig[field.type].canGroup
            ? sourceFields.find((source) => source.groupId === field.groupId)
            : undefined;

        return sourceField
            ? {
                  ...field,
                  ...pickPdfFormFieldGroupSettings(sourceField),
              }
            : field;
    });
}

/**
 * Moves fields into the group `groupId`, or out of any group when it is omitted. Fields of a type
 * that can't be grouped are always left out of groups. A field that joins a group takes on that
 * group's settings, and a field that leaves one drops its name and limit. A new group takes the
 * assignee and "Required?" of its first field in `fieldIds`.
 *
 * @category Internal
 */
export function setPdfFormFieldsGroup({
    fields,
    fieldIds,
    groupId,
}: Readonly<{
    fields: ReadonlyArray<Readonly<PdfFormField>>;
    fieldIds: ReadonlyArray<string>;
    groupId: PdfFormField['groupId'];
}>) {
    const regroupedFields = fields.map((field): PdfFormField => {
        const newGroupId = groupId && pdfFormFieldConfig[field.type].canGroup ? groupId : undefined;

        return !fieldIds.includes(field.id) || (field.groupId || undefined) === newGroupId
            ? field
            : {
                  ...field,
                  groupId: newGroupId,
                  groupMaxChecked: undefined,
                  groupName: undefined,
              };
    });

    if (!groupId) {
        return regroupedFields;
    }

    return syncPdfFormFieldGroupSettings({
        fields: regroupedFields,
        sourceFieldIds: [
            /** The group's existing fields hold its settings, so they win over the joining ones. */
            ...fields.filter((field) => field.groupId === groupId).map((field) => field.id),
            ...fieldIds,
        ],
    });
}

/**
 * The group's `name`, or its numbered default label when it has none.
 *
 * @category Internal
 */
export function getPdfFormFieldGroupLabel({
    group,
    i18n,
}: Readonly<{
    group: Readonly<Pick<PdfFormFieldGroup, 'groupNumber' | 'name'>>;
    i18n: Readonly<{
        groupLabel: (groupNumber: number) => string;
    }>;
}>) {
    return group.name || i18n.groupLabel(group.groupNumber);
}
