import {css, html, listen} from 'element-vir';
import {tooltip, ViraIcon, viraTheme, type ViraIconSvg} from 'vira';

/**
 * Styles for {@link renderRowActionButton}. A row with the `has-row-action` class shows its button
 * while hovered, while it or its button has focus, and while it has the `editing` class.
 *
 * @category Internal
 */
export const rowActionButtonStyles = css`
    .row-action {
        display: inline-flex;
        flex-shrink: 0;
        padding: 4px;
        border: none;
        border-radius: 4px;
        background: none;
        color: inherit;
        cursor: pointer;
        opacity: 0;

        &:hover {
            background-color: ${viraTheme.colors['vira-grey-behind-bg-decoration'].background
                .value};
        }

        &:focus-visible {
            outline: 2px solid ${viraTheme.colors['vira-blue-foreground-non-body'].foreground.value};
        }
    }

    .has-row-action:hover .row-action,
    .has-row-action:focus-within .row-action,
    .has-row-action.editing .row-action {
        opacity: 1;
    }
`;

/**
 * An icon button that only shows on its row, as styled by {@link rowActionButtonStyles}. It is a
 * native button rather than `ViraButton` so that `label` reaches screen readers: `ViraButton`
 * leaves an `aria-label` on its host instead of passing it to its inner button. Pressing it doesn't
 * take focus, so an input in the row isn't blurred before the click.
 *
 * @category Internal
 */
export function renderRowActionButton({
    icon,
    label,
    onClick,
}: Readonly<{
    icon: ViraIconSvg;
    label: string;
    onClick: (event: MouseEvent) => void;
}>) {
    return html`
        <button
            class="row-action"
            type="button"
            aria-label=${label}
            ${tooltip(label)}
            ${listen('pointerdown', (event) => {
                event.preventDefault();
            })}
            ${listen('click', (event) => {
                event.stopPropagation();
                onClick(event);
            })}
        >
            <${ViraIcon.assign({
                icon,
            })}></${ViraIcon}>
        </button>
    `;
}

/**
 * Listens for keys pressed on a row itself, ignoring keys pressed in a control inside the row (such
 * as its rename input). `onKey` returns whether it handled the key, which then gets no default
 * action, so Space doesn't scroll.
 *
 * @category Internal
 */
export function listenForRowKeyPress(onKey: (event: KeyboardEvent) => boolean) {
    return listen('keydown', (event) => {
        if (event.target === event.currentTarget && onKey(event)) {
            event.preventDefault();
        }
    });
}
