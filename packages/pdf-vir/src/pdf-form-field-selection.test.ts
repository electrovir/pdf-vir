import {describe, itCases} from '@augment-vir/test';
import {PdfFormFieldSelection, selectPdfFormFields} from './pdf-form-field-selection.js';

const selectedFieldIds = [
    'a',
    'b',
];

describe(selectPdfFormFields.name, () => {
    itCases(selectPdfFormFields, [
        {
            it: 'narrows the selection to the pressed field',
            input: {
                selectedFieldIds,
                fieldIds: ['a'],
                selection: PdfFormFieldSelection.Only,
            },
            expect: ['a'],
        },
        {
            it: 'keeps the selection when one of its fields is grabbed, with that field last',
            input: {
                selectedFieldIds,
                fieldIds: ['a'],
                selection: PdfFormFieldSelection.Grab,
            },
            expect: [
                'b',
                'a',
            ],
        },
        {
            it: 'drops the selection when another field is grabbed',
            input: {
                selectedFieldIds,
                fieldIds: ['c'],
                selection: PdfFormFieldSelection.Grab,
            },
            expect: ['c'],
        },
        {
            it: 'toggles off fields that are all selected',
            input: {
                selectedFieldIds,
                fieldIds: ['a'],
                selection: PdfFormFieldSelection.Toggle,
            },
            expect: ['b'],
        },
        {
            it: 'toggles on every field when only some are selected',
            input: {
                selectedFieldIds,
                fieldIds: [
                    'b',
                    'c',
                ],
                selection: PdfFormFieldSelection.Toggle,
            },
            expect: [
                'a',
                'b',
                'c',
            ],
        },
    ]);
});
