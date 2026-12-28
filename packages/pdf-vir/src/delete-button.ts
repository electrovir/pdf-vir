import {css, html, listen} from 'element-vir';
import {tooltip, ViraIcon, viraTheme} from 'vira';
import {pdfVirIcons} from './icons.js';

/**
 * Styles for {@link renderDeleteButton}.
 *
 * @category Internal
 */
export const deleteButtonStyles = css`
    .delete-button {
        display: flex;
        flex-shrink: 0;
        justify-content: center;
        align-items: center;
        box-sizing: border-box;
        width: 28px;
        height: 28px;
        padding: 0;
        border: 1px solid transparent;
        border-radius: 6px;
        background: none;
        color: ${viraTheme.colors['vira-red-foreground-non-body'].foreground.value};
        cursor: pointer;

        &:hover {
            border-color: ${viraTheme.colors['vira-red-on-self-body'].foreground.value};
            background-color: ${viraTheme.colors['vira-red-on-self-body'].background.value};
            color: ${viraTheme.colors['vira-red-on-self-body'].foreground.value};
        }

        &:focus-visible {
            outline: 2px solid ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value};
            outline-offset: 2px;
        }
    }
`;

/**
 * A trash can button, as styled by {@link deleteButtonStyles}. It is a native button for the same
 * reason as `renderRowActionButton`'s: `ViraButton` would keep `label` from screen readers.
 *
 * @category Internal
 */
export function renderDeleteButton({
    label,
    onClick,
}: Readonly<{
    label: string;
    onClick: () => void;
}>) {
    return html`
        <button
            class="delete-button"
            type="button"
            aria-label=${label}
            ${tooltip(label)}
            ${listen('click', onClick)}
        >
            <${ViraIcon.assign({
                icon: pdfVirIcons.trash,
            })}></${ViraIcon}>
        </button>
    `;
}
