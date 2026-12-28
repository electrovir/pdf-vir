import {assert} from '@augment-vir/assert';
import {describe, it, itCases} from '@augment-vir/test';
import {getPdfFormFieldGroups, PdfFormFieldType, type PdfFormField} from './pdf-form-field.js';
import {
    areRequiredPdfFormFieldsFilled,
    findOverfilledPdfFormFieldGroups,
    findUnfilledRequiredPdfFormFields,
    isPdfFormFieldFilled,
    isPdfFormFieldGroupFilled,
    setPdfFormFieldValue,
} from './pdf-form-value.js';

function createField(
    overrides: Readonly<Pick<PdfFormField, 'id' | 'type'>> & Partial<PdfFormField>,
) {
    return {
        pageNumber: 1,
        isRequired: true,
        name: '',
        x: 0,
        y: 0,
        width: 0.1,
        height: 0.1,
        ...overrides,
    };
}

const checkboxField = createField({
    id: 'checkbox',
    type: PdfFormFieldType.Checkbox,
});
const textField = createField({
    id: 'text',
    type: PdfFormFieldType.Text,
});
const signatureField = createField({
    id: 'signature',
    type: PdfFormFieldType.Signature,
});
const optionalInitialsField = createField({
    id: 'initials',
    type: PdfFormFieldType.Initials,
    isRequired: false,
});

function createRadioField(id: string) {
    return createField({
        id,
        type: PdfFormFieldType.Circle,
        groupId: 'radio',
    });
}

const radioFieldA = createRadioField('radio-a');
const radioFieldB = createRadioField('radio-b');
const radioFieldC = createRadioField('radio-c');
const radioFields = [
    radioFieldA,
    radioFieldB,
    radioFieldC,
];
const limitedFieldA = {
    ...radioFieldA,
    groupMaxChecked: 2,
};
const limitedFieldB = {
    ...radioFieldB,
    groupMaxChecked: 2,
};
const limitedFieldC = {
    ...radioFieldC,
    groupMaxChecked: 2,
};
const limitedFields = [
    limitedFieldA,
    limitedFieldB,
    limitedFieldC,
];

const allFields = [
    checkboxField,
    textField,
    signatureField,
    optionalInitialsField,
];

describe(isPdfFormFieldFilled.name, () => {
    itCases(isPdfFormFieldFilled, [
        {
            it: 'counts a checked checkbox',
            input: {
                field: checkboxField,
                values: {
                    checkbox: true,
                },
            },
            expect: true,
        },
        {
            it: 'does not count an unchecked checkbox',
            input: {
                field: checkboxField,
                values: {
                    checkbox: false,
                },
            },
            expect: false,
        },
        {
            it: 'does not count whitespace-only text',
            input: {
                field: textField,
                values: {
                    text: '  ',
                },
            },
            expect: false,
        },
        {
            it: 'counts a stamped signature',
            input: {
                field: signatureField,
                values: {
                    signature: 'Jane Doe',
                },
            },
            expect: true,
        },
        {
            it: 'does not count a field with no entry',
            input: {
                field: signatureField,
                values: {},
            },
            expect: false,
        },
    ]);
});

describe(isPdfFormFieldGroupFilled.name, () => {
    const radioFieldOnPageTwo = {
        ...radioFieldC,
        pageNumber: 2,
    };
    const groups = getPdfFormFieldGroups([
        radioFieldA,
        radioFieldB,
        radioFieldOnPageTwo,
        checkboxField,
    ]);

    itCases(isPdfFormFieldGroupFilled, [
        {
            it: 'counts a field whose group has a field checked on another page',
            input: {
                field: radioFieldA,
                groups,
                values: {
                    'radio-c': true,
                },
            },
            expect: true,
        },
        {
            it: 'does not count a group with nothing checked',
            input: {
                field: radioFieldOnPageTwo,
                groups,
                values: {
                    'radio-a': false,
                },
            },
            expect: false,
        },
        {
            it: 'only checks the field itself when it is in no group',
            input: {
                field: checkboxField,
                groups,
                values: {
                    'radio-a': true,
                },
            },
            expect: false,
        },
    ]);
});

describe(findUnfilledRequiredPdfFormFields.name, () => {
    it('lists every field of a required group until one is checked', () => {
        assert.deepEquals(
            [
                findUnfilledRequiredPdfFormFields({
                    fields: radioFields,
                    values: {},
                }),
                findUnfilledRequiredPdfFormFields({
                    fields: radioFields,
                    values: {
                        'radio-b': true,
                    },
                }),
            ],
            [
                radioFields,
                [],
            ],
        );
    });
    it('skips filled and optional fields', () => {
        assert.deepEquals(
            findUnfilledRequiredPdfFormFields({
                fields: allFields,
                values: {
                    checkbox: true,
                },
            }),
            [
                textField,
                signatureField,
            ],
        );
    });
    it("only checks the assignee's own and unassigned fields", () => {
        const ownField = createField({
            id: 'own',
            type: PdfFormFieldType.Signature,
            assigneeId: 'signer-1',
        });

        assert.deepEquals(
            findUnfilledRequiredPdfFormFields({
                fields: [
                    ownField,
                    createField({
                        id: 'other',
                        type: PdfFormFieldType.Signature,
                        assigneeId: 'signer-2',
                    }),
                    textField,
                ],
                values: {},
                assigneeId: 'signer-1',
            }),
            [
                ownField,
                textField,
            ],
        );
    });
});

describe(areRequiredPdfFormFieldsFilled.name, () => {
    itCases(areRequiredPdfFormFieldsFilled, [
        {
            it: 'passes a required group with one field checked',
            input: {
                fields: radioFields,
                values: {
                    'radio-b': true,
                },
            },
            expect: true,
        },
        {
            it: 'fails a required group with nothing checked',
            input: {
                fields: radioFields,
                values: {
                    'radio-b': false,
                },
            },
            expect: false,
        },
        {
            it: 'passes when only optional fields are empty',
            input: {
                fields: allFields,
                values: {
                    checkbox: true,
                    text: 'Jane Doe',
                    signature: 'Jane Doe',
                },
            },
            expect: true,
        },
        {
            it: 'fails when a required field is empty',
            input: {
                fields: allFields,
                values: {
                    text: 'Jane Doe',
                    signature: 'Jane Doe',
                },
            },
            expect: false,
        },
    ]);
});

describe(setPdfFormFieldValue.name, () => {
    itCases(setPdfFormFieldValue, [
        {
            it: 'unchecks the rest of a group that allows one checked field',
            input: {
                field: radioFieldB,
                groups: getPdfFormFieldGroups(radioFields),
                values: {
                    'radio-a': true,
                },
                value: true,
            },
            expect: {
                'radio-a': false,
                'radio-b': true,
            },
        },
        {
            it: 'checks a field in a group that is under its limit',
            input: {
                field: limitedFieldB,
                groups: getPdfFormFieldGroups(limitedFields),
                values: {
                    'radio-a': true,
                },
                value: true,
            },
            expect: {
                'radio-a': true,
                'radio-b': true,
            },
        },
        {
            it: 'blocks checking a field in a group at its limit',
            input: {
                field: limitedFieldC,
                groups: getPdfFormFieldGroups(limitedFields),
                values: {
                    'radio-a': true,
                    'radio-b': true,
                },
                value: true,
            },
            expect: undefined,
        },
        {
            it: 'unchecks a field in a group at its limit',
            input: {
                field: limitedFieldA,
                groups: getPdfFormFieldGroups(limitedFields),
                values: {
                    'radio-a': true,
                    'radio-b': true,
                },
                value: false,
            },
            expect: {
                'radio-a': false,
                'radio-b': true,
            },
        },
        {
            it: "reads the limit from the group rather than the field's own copy",
            input: {
                field: radioFieldC,
                groups: getPdfFormFieldGroups([
                    limitedFieldA,
                    limitedFieldB,
                    radioFieldC,
                ]),
                values: {
                    'radio-a': true,
                    'radio-b': true,
                },
                value: true,
            },
            expect: undefined,
        },
        {
            it: 'leaves ungrouped checkboxes alone',
            input: {
                field: checkboxField,
                groups: getPdfFormFieldGroups([
                    checkboxField,
                    ...radioFields,
                ]),
                values: {
                    'radio-a': true,
                },
                value: true,
            },
            expect: {
                'radio-a': true,
                checkbox: true,
            },
        },
    ]);
});

describe(findOverfilledPdfFormFieldGroups.name, () => {
    it('finds only the group with more checked than its limit', () => {
        assert.deepEquals(
            findOverfilledPdfFormFieldGroups({
                fields: [
                    ...limitedFields,
                    {
                        ...checkboxField,
                        groupId: 'other',
                    },
                ],
                values: {
                    [limitedFieldA.id]: true,
                    [limitedFieldB.id]: true,
                    [limitedFieldC.id]: true,
                    [checkboxField.id]: true,
                },
            }).map((group) => group.id),
            ['radio'],
        );
    });

    it('accepts a group at its limit', () => {
        assert.isLengthExactly(
            findOverfilledPdfFormFieldGroups({
                fields: limitedFields,
                values: {
                    [limitedFieldA.id]: true,
                    [limitedFieldB.id]: true,
                },
            }),
            0,
        );
    });
});
