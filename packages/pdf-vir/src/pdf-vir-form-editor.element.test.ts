import {assert, assertWrap} from '@augment-vir/assert';
import {describe, it, testWeb} from '@augment-vir/test';
import {html, listen} from 'element-vir';
import {ViraThemeColorName} from 'vira';
import {type PdfFormAssignee} from './pdf-form-assignee.js';
import {PdfFormFieldType, type PdfFormField} from './pdf-form-field.js';
import {PdfVirAssigneeList} from './pdf-vir-assignee-list.element.js';
import {PdfVirFormEditor, type PdfVirAssigneesChangeDetail} from './pdf-vir-form-editor.element.js';

const removedAssignee: PdfFormAssignee = {
    id: 'author',
    label: 'Author',
    color: ViraThemeColorName.blue,
};
const remainingAssignee: PdfFormAssignee = {
    id: 'reviewer',
    label: 'Reviewer',
    color: ViraThemeColorName.green,
};

const baseField = {
    type: PdfFormFieldType.Text,
    pageNumber: 1,
    x: 0.1,
    width: 0.3,
    height: 0.05,
    name: '',
    isRequired: false,
};

const removedAssigneeField: PdfFormField = {
    ...baseField,
    id: 'title',
    y: 0.1,
    assigneeId: removedAssignee.id,
};
const remainingAssigneeField: PdfFormField = {
    ...baseField,
    id: 'notes',
    y: 0.2,
    assigneeId: remainingAssignee.id,
};
const unassignedField: PdfFormField = {
    ...baseField,
    id: 'nickname',
    y: 0.3,
};

describe(PdfVirFormEditor.tagName, () => {
    it('clears the assignee of only the fields that a removed assignee had', async () => {
        const details: PdfVirAssigneesChangeDetail[] = [];
        const rendered = await testWeb.render(html`
            <${PdfVirFormEditor.assign({
                pdfSource: '/www-static/demo.pdf',
                pdfiumWasmUrl: '/www-static/pdfium.wasm',
                fields: [
                    removedAssigneeField,
                    remainingAssigneeField,
                    unassignedField,
                ],
                assignees: [
                    removedAssignee,
                    remainingAssignee,
                ],
            })}
                ${listen(PdfVirFormEditor.events.assigneesChange, (event) => {
                    details.push(event.detail);
                })}
            ></${PdfVirFormEditor}>
        `);
        const editor = assertWrap.instanceOf(rendered, PdfVirFormEditor);
        const assigneeList = assertWrap.instanceOf(
            editor.shadowRoot.querySelector(PdfVirAssigneeList.tagName),
            PdfVirAssigneeList,
        );

        /* The delete button only shows while its assignee is being edited. */
        assertWrap
            .instanceOf(assigneeList.shadowRoot.querySelector('.row-action'), HTMLButtonElement)
            .click();
        await assigneeList.updateComplete;
        assertWrap
            .instanceOf(assigneeList.shadowRoot.querySelector('.delete-button'), HTMLButtonElement)
            .click();

        assert.deepEquals(details, [
            {
                assignees: [remainingAssignee],
                fields: [
                    {
                        ...baseField,
                        id: 'title',
                        y: 0.1,
                    },
                    remainingAssigneeField,
                    unassignedField,
                ],
            },
        ]);
    });
});
