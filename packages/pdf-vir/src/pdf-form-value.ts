import {arrayToObject, type PartialWithUndefined, type Values} from '@augment-vir/common';
import {defineShape, recordShape, unionShape} from 'object-shape-tester';
import {canPdfFormAssigneeFill} from './pdf-form-assignee.js';
import {
    findPdfFormFieldGroup,
    getPdfFormFieldGroup,
    getPdfFormFieldGroups,
    pdfFormFieldConfig,
    type PdfFormField,
    type PdfFormFieldGroup,
} from './pdf-form-field.js';

/**
 * Validates {@link PdfFormValues}, such as values loaded from storage before they are passed back
 * into `PdfVirFormFiller`'s `values` input.
 *
 * @category Internal
 */
export const pdfFormValuesShape = defineShape(
    recordShape({
        keys: '',
        values: unionShape(false, ''),
    }),
);

/**
 * What a user has filled into each field of a PDF form, keyed by `PdfFormField.id`. Checkboxes hold
 * a boolean. Text fields hold their text, and signature and initials fields hold the text stamped
 * from the signer's adopted name. A field that hasn't been filled has no entry, or holds `false` or
 * an empty string after its value was removed.
 *
 * @category Internal
 */
export type PdfFormValues = typeof pdfFormValuesShape.runtimeType;

/**
 * The value of a single field in {@link PdfFormValues}.
 *
 * @category Internal
 */
export type PdfFormFieldValue = Values<PdfFormValues>;

/**
 * Checks if a field has a value. A checkbox only counts as filled when it is checked, and text that
 * is only whitespace does not count.
 *
 * @category Internal
 */
export function isPdfFormFieldFilled({
    field,
    values,
}: Readonly<{
    field: Readonly<Pick<PdfFormField, 'id' | 'type'>>;
    values: Readonly<PdfFormValues>;
}>) {
    return pdfFormFieldConfig[field.type].isFilled(values[field.id]);
}

/**
 * Same as {@link isPdfFormFieldFilled} but a grouped field counts as filled when any field in its
 * group is, so that a required group only needs one of its fields checked. `groups` comes from
 * {@link getPdfFormFieldGroups}.
 *
 * @category Internal
 */
export function isPdfFormFieldGroupFilled<const Field extends Readonly<PdfFormField>>({
    field,
    groups,
    values,
}: Readonly<{
    field: Field;
    groups: ReadonlyArray<PdfFormFieldGroup<Field>>;
    values: Readonly<PdfFormValues>;
}>) {
    return getPdfFormFieldGroup({
        field,
        groups,
    }).some((member) => {
        return isPdfFormFieldFilled({
            field: member,
            values,
        });
    });
}

/**
 * Sets one field's value, enforcing the limit of its group like radio buttons do. Checking a field
 * in a group that allows one checked field unchecks the others. Checking a field in a group that
 * allows more, while it is already at its limit, is blocked and returns `undefined`. `groups` comes
 * from {@link getPdfFormFieldGroups}.
 *
 * @category Internal
 */
export function setPdfFormFieldValue<const Field extends Readonly<PdfFormField>>({
    field,
    groups,
    values,
    value,
}: Readonly<{
    field: Field;
    groups: ReadonlyArray<PdfFormFieldGroup<Field>>;
    values: Readonly<PdfFormValues>;
    value: PdfFormFieldValue;
}>) {
    const group = findPdfFormFieldGroup({
        field,
        groups,
    });
    const checkedSiblings = (group?.fields || []).filter((member) => {
        return (
            member.id !== field.id &&
            isPdfFormFieldFilled({
                field: member,
                values,
            })
        );
    });
    const maxChecked = group?.maxChecked ?? 1;

    if (value === true && maxChecked === 1) {
        return {
            ...values,
            ...arrayToObject(
                checkedSiblings,
                (sibling) => {
                    return {
                        key: sibling.id,
                        value: false,
                    };
                },
                {
                    useRequired: true,
                },
            ),
            [field.id]: value,
        };
    } else if (value === true && checkedSiblings.length >= maxChecked) {
        return undefined;
    } else {
        return {
            ...values,
            [field.id]: value,
        };
    }
}

/**
 * Finds every group with more fields checked than its `groupMaxChecked` allows. `PdfVirFormFiller`
 * never lets that happen, so this is for checking submitted values on a server.
 * {@link areRequiredPdfFormFieldsFilled} does not check for it.
 *
 * @category Internal
 */
export function findOverfilledPdfFormFieldGroups<const Field extends Readonly<PdfFormField>>({
    fields,
    values,
}: Readonly<{
    fields: ReadonlyArray<Field>;
    values: Readonly<PdfFormValues>;
}>) {
    return getPdfFormFieldGroups(fields).filter((group) => {
        return (
            group.fields.filter((field) => {
                return isPdfFormFieldFilled({
                    field,
                    values,
                });
            }).length > group.maxChecked
        );
    });
}

/**
 * Finds every required field that {@link isPdfFormFieldGroupFilled} says is not filled, in the order
 * the fields were given. With an `assigneeId`, only the fields that assignee can fill are checked:
 * their own and those assigned to no one.
 *
 * @category Internal
 */
export function findUnfilledRequiredPdfFormFields<const Field extends Readonly<PdfFormField>>({
    fields,
    values,
    assigneeId,
}: Readonly<
    {
        fields: ReadonlyArray<Field>;
        values: Readonly<PdfFormValues>;
    } & PartialWithUndefined<{
        assigneeId: string;
    }>
>) {
    const fillableFields = fields.filter((field) => {
        return canPdfFormAssigneeFill({
            field,
            assigneeId,
        });
    });
    const groups = getPdfFormFieldGroups(fillableFields);

    return fillableFields.filter((field) => {
        return (
            field.isRequired &&
            !isPdfFormFieldGroupFilled({
                field,
                groups,
                values,
            })
        );
    });
}

/**
 * Checks if every required field is filled. Optional fields are ignored. With an `assigneeId`, only
 * the fields that assignee can fill are checked.
 *
 * @category Internal
 */
export function areRequiredPdfFormFieldsFilled(
    params: Readonly<
        {
            fields: ReadonlyArray<Readonly<PdfFormField>>;
            values: Readonly<PdfFormValues>;
        } & PartialWithUndefined<{
            assigneeId: string;
        }>
    >,
) {
    return !findUnfilledRequiredPdfFormFields(params).length;
}
