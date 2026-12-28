import {assert, assertWrap, waitUntil} from '@augment-vir/assert';
import {describe, it, testWeb} from '@augment-vir/test';
import {css, html, listen} from 'element-vir';
import {PdfFormFieldType, type PdfFormField} from './pdf-form-field.js';
import {PdfVirFillableField} from './pdf-vir-fillable-field.element.js';
import {PdfVirFormFiller} from './pdf-vir-form-filler.element.js';
import {PdfVir} from './pdf-vir.element.js';

const baseField = {
    pageNumber: 1,
    x: 0.1,
    width: 0.3,
    height: 0.05,
    name: '',
    isRequired: true,
};

const groupedCheckbox = {
    ...baseField,
    type: PdfFormFieldType.Checkbox,
    groupId: 'color',
};

const fields: PdfFormField[] = [
    {
        ...groupedCheckbox,
        id: 'red',
        y: 0.1,
    },
    {
        ...groupedCheckbox,
        id: 'blue',
        y: 0.2,
    },
    {
        ...baseField,
        type: PdfFormFieldType.Text,
        id: 'nickname',
        y: 0.3,
    },
];

describe(PdfVirFormFiller.tagName, () => {
    it('disables the whole group of a read-only field and does not require it', async () => {
        const details: (typeof PdfVirFormFiller.events.valuesChange)['prototype']['detail'][] = [];
        const rendered = await testWeb.render(html`
            <${PdfVirFormFiller.assign({
                pdfSource: '/www-static/demo.pdf',
                pdfiumWasmUrl: '/www-static/pdfium.wasm',
                fields,
                values: {},
                readOnlyFieldIds: ['red'],
            })}
                style=${css`
                    width: 600px;
                    height: 600px;
                `}
                ${listen(PdfVirFormFiller.events.valuesChange, (event) => {
                    details.push(event.detail);
                })}
            ></${PdfVirFormFiller}>
        `);
        const filler = assertWrap.instanceOf(rendered, PdfVirFormFiller);

        function findControls() {
            const viewer = filler.shadowRoot.querySelector(PdfVir.tagName);
            return Array.from(
                viewer?.shadowRoot?.querySelectorAll(PdfVirFillableField.tagName) || [],
                (element) => {
                    return assertWrap.isDefined(
                        element.shadowRoot?.querySelector<HTMLButtonElement | HTMLInputElement>(
                            'button, input',
                        ),
                    );
                },
            );
        }

        await waitUntil.isTruthy(() => findControls().length === fields.length);

        assert.deepEquals(
            findControls().map((control) => control.disabled),
            [
                true,
                true,
                false,
            ],
        );
        assert.strictEquals(
            filler.shadowRoot.querySelector('.required-left')?.textContent.trim(),
            '1 required left',
        );

        const textInput = assertWrap.instanceOf(findControls()[2], HTMLInputElement);
        textInput.value = 'Sunny';
        textInput.dispatchEvent(new Event('input'));

        assert.deepEquals(details, [
            {
                values: {
                    nickname: 'Sunny',
                },
                unfilledRequiredFields: [],
            },
        ]);
    });
});
