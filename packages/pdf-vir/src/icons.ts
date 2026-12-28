import {arrayToObject} from '@augment-vir/common';
import {html, type CSSResult} from 'element-vir';
import {
    createColoredIcon,
    createSizedIcon,
    defineIcon,
    LoaderAnimated24Icon,
    LucideCalendarIcon,
    LucideCaseUpperIcon,
    LucideCheckIcon,
    LucideCircleSmallIcon,
    LucideEyeIcon,
    LucidePencilIcon,
    LucidePlusIcon,
    LucideRotateCcwIcon,
    LucideSignatureIcon,
    LucideSquareCheckIcon,
    LucideTextCursorInputIcon,
    LucideTrashIcon,
    LucideZoomInIcon,
    LucideZoomOutIcon,
    viraIconCssVars,
    viraTheme,
} from 'vira';
import {getPdfFormAssigneeColorValues, pdfFormAssigneeColors} from './pdf-form-assignee.js';
import type {PdfFormFieldType} from './pdf-form-field.js';

/**
 * The hand-drawn loop that marks a circled {@link PdfFormFieldType.Circle} field, in a 100 by 100
 * `viewBox`. Draw it with `preserveAspectRatio="none"` and `vector-effect="non-scaling-stroke"` so
 * it stretches to any field shape without warping the pen width.
 *
 * @category Internal
 */
export const circleMarkPath =
    'M 66 14 C 30 8, 5 22, 5 52 C 5 80, 36 95, 62 94 C 88 92, 96 70, 95 46 C 94 20, 72 4, 34 5';

function createAssigneeDotIcon(color: CSSResult) {
    return createColoredIcon(LucideCircleSmallIcon, {
        'vira-icon-fill-color': color,
        'vira-icon-stroke-color': color,
    });
}

/**
 * Every icon pdf-vir renders.
 *
 * @category Internal
 */
export const pdfVirIcons = {
    add: LucidePlusIcon,
    assigneeDots: arrayToObject(
        pdfFormAssigneeColors,
        (color) => {
            return {
                key: color,
                value: createAssigneeDotIcon(getPdfFormAssigneeColorValues(color).uiAccent),
            };
        },
        {
            useRequired: true,
        },
    ),
    calendar: LucideCalendarIcon,
    caseUpper: LucideCaseUpperIcon,
    check: LucideCheckIcon,
    circleMark: defineIcon({
        name: 'CircleMark',
        /* The `viewBox` is taller than the path so the loop draws as a wide oval, like a circled word. */
        svgTemplate: html`
            <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="-2 -40 104 180"
                preserveAspectRatio="none"
                fill="none"
                stroke=${viraIconCssVars['vira-icon-stroke-color'].value}
                stroke-width=${viraIconCssVars['vira-icon-stroke-width'].value}
                stroke-linecap="round"
            >
                <path vector-effect="non-scaling-stroke" d=${circleMarkPath}></path>
            </svg>
        `,
    }),
    edit: LucidePencilIcon,
    editSmall: createSizedIcon(LucidePencilIcon, 12),
    everyoneDot: createAssigneeDotIcon(
        viraTheme.colors['vira-grey-foreground-placeholder'].foreground.value,
    ),
    loader: LoaderAnimated24Icon,
    preview: LucideEyeIcon,
    resetZoom: LucideRotateCcwIcon,
    saveSmall: createSizedIcon(LucideCheckIcon, 12),
    signature: LucideSignatureIcon,
    squareCheck: LucideSquareCheckIcon,
    textCursorInput: LucideTextCursorInputIcon,
    trash: LucideTrashIcon,
    zoomIn: LucideZoomInIcon,
    zoomOut: LucideZoomOutIcon,
};
