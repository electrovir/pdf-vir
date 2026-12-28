import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {
    setPdfFormFieldsGroup,
    syncPdfFormFieldGroupSettings,
} from './pdf-form-field-group-settings.js';
import {PdfFormFieldType, type PdfFormField} from './pdf-form-field.js';

const baseField = {
    x: 0.2,
    y: 0.3,
    width: 0.25,
    height: 0.1,
    type: PdfFormFieldType.Checkbox,
    pageNumber: 1,
    isRequired: false,
    name: '',
};

const sizeSmall = {
    ...baseField,
    id: 'size-small',
    groupId: 'size',
    groupName: 'Size',
    groupMaxChecked: 2,
    assigneeId: 'buyer',
};
const sizeLarge = {
    ...baseField,
    id: 'size-large',
    pageNumber: 2,
    groupId: 'size',
};
const loose = {
    ...baseField,
    id: 'loose',
    isRequired: true,
    assigneeId: 'seller',
};
const text = {
    ...baseField,
    id: 'text',
    type: PdfFormFieldType.Text,
    groupId: 'size',
};

function readSettings(fields: ReadonlyArray<Readonly<PdfFormField>>) {
    return fields.map((field) => {
        /* Not `selectFrom`, which drops the keys a field leaves out instead of reading them as `undefined`. */
        return {
            id: field.id,
            groupId: field.groupId,
            groupName: field.groupName,
            groupMaxChecked: field.groupMaxChecked,
            assigneeId: field.assigneeId,
            isRequired: field.isRequired,
        };
    });
}

describe(syncPdfFormFieldGroupSettings.name, () => {
    it("copies the first source field's settings across its group, including other pages", () => {
        assert.deepEquals(
            readSettings(
                syncPdfFormFieldGroupSettings({
                    fields: [
                        sizeSmall,
                        sizeLarge,
                        loose,
                    ],
                    sourceFieldIds: [
                        'loose',
                        'size-small',
                        'size-large',
                    ],
                }),
            ),
            [
                {
                    id: 'size-small',
                    groupId: 'size',
                    groupName: 'Size',
                    groupMaxChecked: 2,
                    assigneeId: 'buyer',
                    isRequired: false,
                },
                {
                    id: 'size-large',
                    groupId: 'size',
                    groupName: 'Size',
                    groupMaxChecked: 2,
                    assigneeId: 'buyer',
                    isRequired: false,
                },
                {
                    id: 'loose',
                    groupId: undefined,
                    groupName: undefined,
                    groupMaxChecked: undefined,
                    assigneeId: 'seller',
                    isRequired: true,
                },
            ],
        );
    });

    it("leaves fields that can't be grouped alone", () => {
        assert.deepEquals(
            syncPdfFormFieldGroupSettings({
                fields: [
                    sizeSmall,
                    text,
                ],
                sourceFieldIds: [
                    'size-small',
                ],
            })[1],
            text,
        );
    });
});

describe(setPdfFormFieldsGroup.name, () => {
    it("gives a field that joins a group the group's settings", () => {
        assert.deepEquals(
            readSettings(
                setPdfFormFieldsGroup({
                    fields: [
                        sizeSmall,
                        loose,
                    ],
                    fieldIds: [
                        'loose',
                    ],
                    groupId: 'size',
                }),
            )[1],
            {
                id: 'loose',
                groupId: 'size',
                groupName: 'Size',
                groupMaxChecked: 2,
                assigneeId: 'buyer',
                isRequired: false,
            },
        );
    });

    it("keeps a group's name and limit when its own field is put in it again", () => {
        const fields = [
            sizeSmall,
            {
                ...sizeLarge,
                groupName: 'Size',
                groupMaxChecked: 2,
                assigneeId: 'buyer',
            },
        ];

        assert.deepEquals(
            setPdfFormFieldsGroup({
                fields,
                fieldIds: [
                    'size-large',
                ],
                groupId: 'size',
            }),
            fields,
        );
    });

    it('clears the name and limit of every field taken out of groups', () => {
        assert.deepEquals(
            readSettings(
                setPdfFormFieldsGroup({
                    fields: [
                        sizeSmall,
                        text,
                    ],
                    fieldIds: [
                        'size-small',
                        'text',
                    ],
                    groupId: undefined,
                }),
            ),
            [
                {
                    id: 'size-small',
                    groupId: undefined,
                    groupName: undefined,
                    groupMaxChecked: undefined,
                    assigneeId: 'buyer',
                    isRequired: false,
                },
                {
                    id: 'text',
                    groupId: undefined,
                    groupName: undefined,
                    groupMaxChecked: undefined,
                    assigneeId: undefined,
                    isRequired: false,
                },
            ],
        );
    });

    it("gives a new group the settings of its first field and keeps fields that can't be grouped out", () => {
        assert.deepEquals(
            readSettings(
                setPdfFormFieldsGroup({
                    fields: [
                        sizeSmall,
                        loose,
                        text,
                    ],
                    fieldIds: [
                        'loose',
                        'size-small',
                        'text',
                    ],
                    groupId: 'new',
                }),
            ),
            [
                {
                    id: 'size-small',
                    groupId: 'new',
                    groupName: undefined,
                    groupMaxChecked: undefined,
                    assigneeId: 'seller',
                    isRequired: true,
                },
                {
                    id: 'loose',
                    groupId: 'new',
                    groupName: undefined,
                    groupMaxChecked: undefined,
                    assigneeId: 'seller',
                    isRequired: true,
                },
                {
                    id: 'text',
                    groupId: undefined,
                    groupName: undefined,
                    groupMaxChecked: undefined,
                    assigneeId: undefined,
                    isRequired: false,
                },
            ],
        );
    });
});
