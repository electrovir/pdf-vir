import {css} from 'element-vir';
import {getPdfFormFieldBoxBounds, type PdfFormField} from './pdf-form-field.js';

/** How far a group's box reaches past its outermost fields. */
const groupBoxPaddingPx = 6;

/**
 * Positions a box around every field in `fields` that is on the given page, for an element inside
 * that page's overlay. Returns `undefined` when none of them are on the page.
 *
 * @category Internal
 */
export function buildPdfFormFieldGroupBoxCss({
    fields,
    pageNumber,
}: Readonly<{
    fields: ReadonlyArray<Readonly<PdfFormField>>;
    pageNumber: number;
}>) {
    const pageFields = fields.filter((field) => field.pageNumber === pageNumber);
    if (!pageFields.length) {
        return undefined;
    }
    const bounds = getPdfFormFieldBoxBounds(pageFields);

    return css`
        position: absolute;
        left: calc(${bounds.x * 100}% - ${groupBoxPaddingPx}px);
        top: calc(${bounds.y * 100}% - ${groupBoxPaddingPx}px);
        width: calc(${bounds.width * 100}% + ${groupBoxPaddingPx * 2}px);
        height: calc(${bounds.height * 100}% + ${groupBoxPaddingPx * 2}px);
        box-sizing: border-box;
        border-radius: 4px;
        pointer-events: none;
    `;
}
