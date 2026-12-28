/**
 * How a press on a `PdfVirFormField` changes which fields are selected, as the detail of its
 * `fieldSelect` event.
 *
 * @category Internal
 */
export enum PdfFormFieldSelection {
    /** Select only this field. */
    Only = 'only',
    /**
     * Keep the current selection if it includes this field, so that a drag moves all of it, and
     * otherwise select only this field. Either way this field gets the selection's controls.
     */
    Grab = 'grab',
    /** Add this field to the selection, or remove it if it is already selected. */
    Toggle = 'toggle',
}

/**
 * The selection after a press on the fields `fieldIds`, such as a single field or every field of a
 * group. The pressed fields end up last, where the editor looks for the field that shows the
 * selection's toolbar.
 *
 * @category Internal
 */
export function selectPdfFormFields({
    selectedFieldIds,
    fieldIds,
    selection,
}: Readonly<{
    selectedFieldIds: ReadonlyArray<string>;
    fieldIds: ReadonlyArray<string>;
    selection: PdfFormFieldSelection;
}>) {
    const isAllSelected = fieldIds.every((id) => selectedFieldIds.includes(id));
    const otherIds = selectedFieldIds.filter((id) => !fieldIds.includes(id));

    const selectionHandlers: Record<PdfFormFieldSelection, () => string[]> = {
        [PdfFormFieldSelection.Only]() {
            return [...fieldIds];
        },
        [PdfFormFieldSelection.Grab]() {
            return isAllSelected
                ? [
                      ...otherIds,
                      ...fieldIds,
                  ]
                : [...fieldIds];
        },
        [PdfFormFieldSelection.Toggle]() {
            return isAllSelected
                ? otherIds
                : [
                      ...otherIds,
                      ...fieldIds,
                  ];
        },
    };

    return selectionHandlers[selection]();
}
