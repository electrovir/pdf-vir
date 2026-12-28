import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {getPdfFormFieldList, movePdfFormFields} from './pdf-form-field-list.js';
import {PdfFormFieldType, type PdfFormField} from './pdf-form-field.js';

function createListField(id: string, groupId?: string | undefined) {
    return {
        x: 0.2,
        y: 0.3,
        width: 0.25,
        height: 0.1,
        id,
        type: PdfFormFieldType.Checkbox,
        pageNumber: 1,
        isRequired: false,
        name: '',
        groupId,
    };
}

describe(getPdfFormFieldList.name, () => {
    it('nests each group where its first field is', () => {
        const loose = createListField('loose');
        const first = createListField('first', 'size');
        const second = createListField('second', 'size');
        const otherPage = {
            ...createListField('other-page', 'size'),
            pageNumber: 2,
        };

        assert.deepEquals(
            getPdfFormFieldList({
                fields: [
                    first,
                    otherPage,
                    loose,
                    second,
                ],
                pageNumber: 1,
            }),
            [
                {
                    group: {
                        id: 'size',
                        groupNumber: 1,
                        name: undefined,
                        maxChecked: 1,
                        fields: [
                            first,
                            otherPage,
                            second,
                        ],
                    },
                    members: [
                        first,
                        second,
                    ],
                },
                {
                    field: loose,
                },
            ],
        );
    });
});

describe(movePdfFormFields.name, () => {
    const looseA = createListField('loose-a');
    const looseB = createListField('loose-b');
    const member = {
        ...createListField('member', 'size'),
        groupName: 'Size',
        groupMaxChecked: 2,
    };
    const otherPage = {
        ...createListField('other-page'),
        pageNumber: 2,
    };
    const fields = [
        looseA,
        otherPage,
        member,
        looseB,
    ];

    function readOrder(movedFields: ReadonlyArray<Readonly<PdfFormField>>) {
        return movedFields.map((field) => {
            /* Not `selectFrom`, which drops the keys a field leaves out instead of reading them as `undefined`. */
            return {
                id: field.id,
                groupId: field.groupId,
                groupName: field.groupName,
            };
        });
    }

    it('moves a field into a group with its settings, keeping other pages in place', () => {
        const movedFields = movePdfFormFields({
            fields,
            fieldIds: [
                'loose-a',
            ],
            beforeFieldId: 'loose-b',
            groupId: 'size',
        });

        assert.deepEquals(readOrder(movedFields), [
            {
                id: 'member',
                groupId: 'size',
                groupName: 'Size',
            },
            {
                id: 'other-page',
                groupId: undefined,
                groupName: undefined,
            },
            {
                id: 'loose-a',
                groupId: 'size',
                groupName: 'Size',
            },
            {
                id: 'loose-b',
                groupId: undefined,
                groupName: undefined,
            },
        ]);
    });

    it('moves a field out of its group to the end of the page', () => {
        assert.deepEquals(
            readOrder(
                movePdfFormFields({
                    fields,
                    fieldIds: [
                        'member',
                    ],
                }),
            ),
            [
                {
                    id: 'loose-a',
                    groupId: undefined,
                    groupName: undefined,
                },
                {
                    id: 'other-page',
                    groupId: undefined,
                    groupName: undefined,
                },
                {
                    id: 'loose-b',
                    groupId: undefined,
                    groupName: undefined,
                },
                {
                    id: 'member',
                    groupId: undefined,
                    groupName: undefined,
                },
            ],
        );
    });

    it('moves every field of a group together, keeping its settings', () => {
        const secondMember = {
            ...member,
            id: 'second-member',
        };

        assert.deepEquals(
            readOrder(
                movePdfFormFields({
                    fields: [
                        looseA,
                        member,
                        secondMember,
                        looseB,
                    ],
                    fieldIds: [
                        'member',
                        'second-member',
                    ],
                    beforeFieldId: 'loose-a',
                    groupId: 'size',
                }),
            ),
            [
                {
                    id: 'member',
                    groupId: 'size',
                    groupName: 'Size',
                },
                {
                    id: 'second-member',
                    groupId: 'size',
                    groupName: 'Size',
                },
                {
                    id: 'loose-a',
                    groupId: undefined,
                    groupName: undefined,
                },
                {
                    id: 'loose-b',
                    groupId: undefined,
                    groupName: undefined,
                },
            ],
        );
    });

    it('leaves the rest of a group in place when its first field moves out', () => {
        assert.deepEquals(
            movePdfFormFields({
                fields: [
                    member,
                    looseA,
                    looseB,
                    {
                        ...member,
                        id: 'second-member',
                    },
                ],
                fieldIds: [
                    'member',
                ],
                beforeFieldId: 'loose-b',
            }).map((field) => field.id),
            [
                'second-member',
                'loose-a',
                'member',
                'loose-b',
            ],
        );
    });

    it('leaves a field in place when it is dropped before itself', () => {
        assert.deepEquals(
            movePdfFormFields({
                fields: [
                    looseA,
                    looseB,
                    member,
                ],
                fieldIds: [
                    'loose-a',
                ],
                beforeFieldId: 'loose-a',
            }).map((field) => field.id),
            [
                'loose-a',
                'loose-b',
                'member',
            ],
        );
    });

    it('keeps a field that can not be grouped out of groups', () => {
        assert.deepEquals(
            readOrder(
                movePdfFormFields({
                    fields: [
                        member,
                        {
                            ...looseA,
                            type: PdfFormFieldType.Text,
                        },
                    ],
                    fieldIds: [
                        'loose-a',
                    ],
                    groupId: 'size',
                }),
            ),
            [
                {
                    id: 'member',
                    groupId: 'size',
                    groupName: 'Size',
                },
                {
                    id: 'loose-a',
                    groupId: undefined,
                    groupName: undefined,
                },
            ],
        );
    });
});
