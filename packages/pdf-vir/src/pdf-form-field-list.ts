import {assertWrap} from '@augment-vir/assert';
import {type PartialWithUndefined} from '@augment-vir/common';
import {setPdfFormFieldsGroup} from './pdf-form-field-group-settings.js';
import {
    findPdfFormFieldGroup,
    getPdfFormFieldGroups,
    type PdfFormField,
    type PdfFormFieldGroup,
} from './pdf-form-field.js';

/**
 * One row of {@link getPdfFormFieldList}: a field in no group, or a group with its fields on the
 * page.
 *
 * @category Internal
 */
export type PdfFormFieldListEntry<Field extends Readonly<PdfFormField> = Readonly<PdfFormField>> =
    | {
          field: Field;
      }
    | {
          group: PdfFormFieldGroup<Field>;
          members: Field[];
      };

/**
 * The fields on one page in the order of `fields`, with each group placed where its first field on
 * the page is and holding all of its fields on the page.
 *
 * @category Internal
 */
export function getPdfFormFieldList<const Field extends Readonly<PdfFormField>>({
    fields,
    pageNumber,
}: Readonly<{
    fields: ReadonlyArray<Field>;
    pageNumber: number;
}>) {
    const groups = getPdfFormFieldGroups(fields);

    return fields
        .filter((field) => field.pageNumber === pageNumber)
        .reduce<PdfFormFieldListEntry<Field>[]>((entries, field) => {
            const group = findPdfFormFieldGroup({
                field,
                groups,
            });

            if (!group) {
                return [
                    ...entries,
                    {
                        field,
                    },
                ];
            } else if (entries.some((entry) => 'group' in entry && entry.group.id === group.id)) {
                return entries;
            } else {
                return [
                    ...entries,
                    {
                        group,
                        members: group.fields.filter((member) => member.pageNumber === pageNumber),
                    },
                ];
            }
        }, []);
}

/**
 * Moves fields, all on the same page, to just before `beforeFieldId` (or to the end of the page)
 * and into the group `groupId`, or out of any group when it is omitted, as
 * {@link setPdfFormFieldsGroup} does.
 *
 * Every page's fields keep their slots in `fields`, and this page's fields are put in the order
 * that {@link getPdfFormFieldList} lists them, which puts each group's fields together, before the
 * move.
 *
 * @category Internal
 */
export function movePdfFormFields({
    fields,
    fieldIds,
    beforeFieldId,
    groupId,
}: Readonly<
    {
        fields: ReadonlyArray<Readonly<PdfFormField>>;
        fieldIds: ReadonlyArray<string>;
    } & PartialWithUndefined<{
        beforeFieldId: string;
        groupId: string;
    }>
>) {
    const pageNumber = fields.find((field) => fieldIds.includes(field.id))?.pageNumber;
    if (pageNumber == undefined) {
        return [...fields];
    }

    const pageFields = getPdfFormFieldList({
        fields,
        pageNumber,
    }).flatMap((entry) => ('field' in entry ? [entry.field] : entry.members));
    const movedFields = pageFields.filter((field) => fieldIds.includes(field.id));
    const remainingFields = pageFields.filter((field) => !movedFields.includes(field));
    const beforeIndex = pageFields.findIndex((field) => field.id === beforeFieldId);
    /** Dropping in front of a moved field means in front of whatever follows the moved fields. */
    const anchorField =
        beforeIndex === -1
            ? undefined
            : pageFields.slice(beforeIndex).find((field) => !movedFields.includes(field));
    const insertIndex = anchorField ? remainingFields.indexOf(anchorField) : remainingFields.length;
    const newPageFields = remainingFields.toSpliced(insertIndex, 0, ...movedFields);

    const pageSlots = fields.flatMap((field, index) => {
        return field.pageNumber === pageNumber ? [index] : [];
    });

    return setPdfFormFieldsGroup({
        fields: fields.map((field, index) => {
            const slot = pageSlots.indexOf(index);
            return slot === -1 ? field : assertWrap.isDefined(newPageFields[slot]);
        }),
        fieldIds,
        groupId,
    });
}
