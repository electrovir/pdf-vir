import {check} from '@augment-vir/assert';
import {clamp, randomString, type PartialWithUndefined} from '@augment-vir/common';
import {
    defineShape,
    enumShape,
    nullableShape,
    optionalShape,
    unknownShape,
} from 'object-shape-tester';
import {type ViraIconSvg} from 'vira';
import {pdfVirIcons} from './icons.js';
import {getPageAspectRatio, getPageIntrinsicWidth, type PagePointSize} from './page-layout.js';
import {getSignerInitials, normalizeSignerName} from './pdf-form-signature.js';
import type {PdfFormFieldValue} from './pdf-form-value.js';

/**
 * Every kind of field that `PdfVirFormEditor` can place on a PDF.
 *
 * @category Internal
 */
export enum PdfFormFieldType {
    Signature = 'signature',
    Initials = 'initials',
    Text = 'text',
    Date = 'date',
    Checkbox = 'checkbox',
    /** Clicked to circle whatever on the page it covers, such as one choice out of several. */
    Circle = 'circle',
}

/**
 * Shape for {@link PdfFormFieldBox}.
 *
 * @category Internal
 */
export const pdfFormFieldBoxShape = defineShape({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
});

/**
 * A field's position and size as fractions (0 to 1) of its page's width and height, measured from
 * the page's top-left corner. Fractions keep a field in place at any zoom level or render size. To
 * draw onto the PDF itself, multiply by the page size in points and flip the y axis: PDF
 * coordinates start at the bottom-left.
 *
 * @category Internal
 */
export type PdfFormFieldBox = typeof pdfFormFieldBoxShape.runtimeType;

/**
 * Validates a {@link PdfFormField}, such as one loaded from storage before it is passed back into
 * `PdfVirFormEditor`'s `fields` input.
 *
 * @category Internal
 */
export const pdfFormFieldShape = defineShape({
    ...pdfFormFieldBoxShape.default,
    id: '',
    type: enumShape(PdfFormFieldType),
    /**
     * What the form calls this field, such as "Full name". Empty when unnamed, in which case the
     * field's type label is shown instead.
     */
    name: '',
    /** Starts at 1. */
    pageNumber: 0,
    isRequired: false,
    /** The `PdfFormAssignee.id` of who fills this field. Anyone can fill a field without one. */
    assigneeId: nullableShape(''),
    /**
     * Fields that share a `groupId` limit how many of them can be checked at once, like radio
     * buttons. Only used by types with `canGroup` set in {@link pdfFormFieldConfig}. Every field in
     * a group also shares its `assigneeId`, `isRequired`, `groupMaxChecked`, and `groupName`, and
     * `PdfVirFormEditor` keeps them in sync.
     */
    groupId: nullableShape(''),
    /** How many fields in this field's group can be checked at once. Defaults to 1. */
    groupMaxChecked: nullableShape(0),
    /** Replaces the default "Group N" label. */
    groupName: nullableShape(''),
    /**
     * Anything the consumer wants to store on the field, such as which data fills it. Must be
     * JSON-serializable. Pdf-vir never reads it, but keeps it through every edit, including
     * duplicating the field. Validate it with your own shape after loading it.
     */
    customData: optionalShape(unknownShape(), {
        alsoUndefined: true,
    }),
});

/**
 * One field placed on a PDF by `PdfVirFormEditor`.
 *
 * @category Internal
 */
export type PdfFormField = typeof pdfFormFieldShape.runtimeType;

function isNonBlankString(this: void, value: PdfFormFieldValue | undefined) {
    return check.isString(value) && !!value.trim();
}

/**
 * Everything that varies between {@link PdfFormFieldType}s: how a field is drawn, how big it starts
 * out, when it counts as filled, and what clicking it stamps.
 *
 * @category Internal
 */
export const pdfFormFieldConfig: Readonly<
    Record<
        PdfFormFieldType,
        {
            label: string;
            icon: ViraIconSvg;
            /** Size of a newly placed field. */
            defaultSize: {
                widthPoints: number;
                heightPoints: number;
            };
            /** Whether a newly placed field of this type is required. */
            requiredByDefault: boolean;
            /** Whether fields of this type can be grouped with `PdfFormField.groupId`. */
            canGroup: boolean;
            /** Checks whether the field has been filled or not. */
            isFilled: (value: PdfFormFieldValue | undefined) => boolean;
            /**
             * Derives the text that clicking the field stamps into it from the signer's adopted
             * name, or `undefined` for field types that are filled some other way.
             */
            getStampText: ((signerName: string) => string) | undefined;
        }
    >
> = {
    [PdfFormFieldType.Checkbox]: {
        label: 'Checkbox',
        icon: pdfVirIcons.squareCheck,
        defaultSize: {
            widthPoints: 18,
            heightPoints: 18,
        },
        requiredByDefault: false,
        canGroup: true,
        isFilled(value) {
            return value === true;
        },
        getStampText: undefined,
    },
    [PdfFormFieldType.Text]: {
        label: 'Text',
        icon: pdfVirIcons.textCursorInput,
        defaultSize: {
            widthPoints: 150,
            heightPoints: 22,
        },
        requiredByDefault: true,
        canGroup: false,
        isFilled: isNonBlankString,
        getStampText: undefined,
    },
    [PdfFormFieldType.Date]: {
        label: 'Date',
        icon: pdfVirIcons.calendar,
        defaultSize: {
            widthPoints: 90,
            heightPoints: 22,
        },
        requiredByDefault: true,
        canGroup: false,
        isFilled: isNonBlankString,
        getStampText: undefined,
    },
    [PdfFormFieldType.Circle]: {
        label: 'Circle',
        icon: pdfVirIcons.circleMark,
        defaultSize: {
            widthPoints: 50,
            heightPoints: 24,
        },
        requiredByDefault: false,
        canGroup: true,
        isFilled(value) {
            return value === true;
        },
        getStampText: undefined,
    },
    [PdfFormFieldType.Signature]: {
        label: 'Signature',
        icon: pdfVirIcons.signature,
        defaultSize: {
            widthPoints: 160,
            heightPoints: 40,
        },
        requiredByDefault: true,
        canGroup: false,
        isFilled: isNonBlankString,
        getStampText: normalizeSignerName,
    },
    [PdfFormFieldType.Initials]: {
        label: 'Initials',
        icon: pdfVirIcons.caseUpper,
        defaultSize: {
            widthPoints: 60,
            heightPoints: 30,
        },
        requiredByDefault: true,
        canGroup: false,
        isFilled: isNonBlankString,
        getStampText: getSignerInitials,
    },
};

/**
 * Shifts a box by the given fractions of the page, stopping at the page edges instead of letting
 * any part of the box leave the page.
 *
 * @category Internal
 */
export function movePdfFormFieldBox({
    box,
    deltaX,
    deltaY,
}: Readonly<{
    box: Readonly<PdfFormFieldBox>;
    deltaX: number;
    deltaY: number;
}>) {
    return {
        ...box,
        x: clamp(box.x + deltaX, {
            min: 0,
            max: 1 - box.width,
        }),
        y: clamp(box.y + deltaY, {
            min: 0,
            max: 1 - box.height,
        }),
    };
}

/**
 * Same as {@link movePdfFormFieldBox} but for several boxes at once: every box shifts by the same
 * amount, which stops as soon as any one of them reaches a page edge, so the boxes keep their
 * arrangement.
 *
 * @category Internal
 */
export function movePdfFormFieldBoxes<Box extends Readonly<PdfFormFieldBox>>({
    boxes,
    deltaX,
    deltaY,
}: Readonly<{
    boxes: ReadonlyArray<Box>;
    deltaX: number;
    deltaY: number;
}>) {
    const clampedDeltaX = clamp(deltaX, {
        min: Math.max(...boxes.map((box) => -box.x)),
        max: Math.min(...boxes.map((box) => 1 - box.width - box.x)),
    });
    const clampedDeltaY = clamp(deltaY, {
        min: Math.max(...boxes.map((box) => -box.y)),
        max: Math.min(...boxes.map((box) => 1 - box.height - box.y)),
    });

    return boxes.map((box) => {
        return {
            ...box,
            x: box.x + clampedDeltaX,
            y: box.y + clampedDeltaY,
        };
    });
}

/**
 * The smallest box that contains every given box.
 *
 * @category Internal
 */
export function getPdfFormFieldBoxBounds(boxes: ReadonlyArray<Readonly<PdfFormFieldBox>>) {
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));

    return {
        x: left,
        y: top,
        width: Math.max(...boxes.map((box) => box.x + box.width)) - left,
        height: Math.max(...boxes.map((box) => box.y + box.height)) - top,
    };
}

/**
 * Grows or shrinks a box from its bottom-right corner, keeping its top-left corner in place. The
 * box never extends past the page edges, even if that makes it smaller than the given minimum.
 *
 * @category Internal
 */
export function resizePdfFormFieldBox({
    box,
    deltaWidth,
    deltaHeight,
    minWidth,
    minHeight,
}: Readonly<{
    box: Readonly<PdfFormFieldBox>;
    deltaWidth: number;
    deltaHeight: number;
    minWidth: number;
    minHeight: number;
}>) {
    return {
        ...box,
        width: clamp(box.width + deltaWidth, {
            min: minWidth,
            max: 1 - box.x,
        }),
        height: clamp(box.height + deltaHeight, {
            min: minHeight,
            max: 1 - box.y,
        }),
    };
}

/**
 * Creates a new field of the type's default size, centered on the given point (fractions of the
 * page) and then pushed back inside the page if it would hang off an edge.
 *
 * @category Internal
 */
export function createPdfFormField({
    type,
    pageNumber,
    pageSize,
    centerX,
    centerY,
    assigneeId,
}: Readonly<
    {
        type: PdfFormFieldType;
        pageNumber: number;
        /** `undefined` falls back to US letter. */
        pageSize: Readonly<PagePointSize> | undefined;
        centerX: number;
        centerY: number;
    } & PartialWithUndefined<{
        assigneeId: string;
    }>
>) {
    const pageWidthPoints = getPageIntrinsicWidth(pageSize);
    const pageHeightPoints = pageWidthPoints / getPageAspectRatio(pageSize);
    const width = Math.min(pdfFormFieldConfig[type].defaultSize.widthPoints / pageWidthPoints, 1);
    const height = Math.min(
        pdfFormFieldConfig[type].defaultSize.heightPoints / pageHeightPoints,
        1,
    );

    return {
        id: randomString(),
        type,
        name: '',
        pageNumber,
        isRequired: pdfFormFieldConfig[type].requiredByDefault,
        ...(assigneeId
            ? {
                  assigneeId,
              }
            : {}),
        ...movePdfFormFieldBox({
            box: {
                x: centerX - width / 2,
                y: centerY - height / 2,
                width,
                height,
            },
            deltaX: 0,
            deltaY: 0,
        }),
    };
}

/**
 * One group of fields from {@link getPdfFormFieldGroups}. Its settings live on every member field,
 * so these come from the group's first field.
 *
 * @category Internal
 */
export type PdfFormFieldGroup<Field extends Readonly<PdfFormField> = Readonly<PdfFormField>> = {
    id: string;
    /** Starts at 1. Used to label a group that has no `name`. */
    groupNumber: number;
    /** A whole number of at least 1, whatever the fields' `groupMaxChecked` holds. */
    maxChecked: number;
    /** In the order of the `fields` the groups were read from. */
    fields: Field[];
} & PartialWithUndefined<{
    name: string;
}>;

/**
 * Every group in use, in the order that each group's first field appears in `fields`. Ordering by
 * `fields` instead of by position on the page keeps a group's number from changing when its fields
 * are moved. Fields of a type that can't be grouped are left out of every group.
 *
 * @category Internal
 */
export function getPdfFormFieldGroups<const Field extends Readonly<PdfFormField>>(
    fields: ReadonlyArray<Field>,
) {
    return fields.reduce<PdfFormFieldGroup<Field>[]>((groups, field) => {
        if (!field.groupId || !pdfFormFieldConfig[field.type].canGroup) {
            return groups;
        }
        const existingGroup = groups.find((group) => group.id === field.groupId);

        return existingGroup
            ? groups.map((group) => {
                  return group === existingGroup
                      ? {
                            ...group,
                            fields: [
                                ...group.fields,
                                field,
                            ],
                        }
                      : group;
              })
            : [
                  ...groups,
                  {
                      id: field.groupId,
                      groupNumber: groups.length + 1,
                      /** `NaN` falls through to the default too. */
                      maxChecked: Math.max(Math.floor(field.groupMaxChecked ?? 1), 1) || 1,
                      fields: [field],
                      name: field.groupName || undefined,
                  },
              ];
    }, []);
}

/**
 * Finds the group from {@link getPdfFormFieldGroups} that the given field belongs to, or `undefined`
 * when it is in no group.
 *
 * @category Internal
 */
export function findPdfFormFieldGroup<const Field extends Readonly<PdfFormField>>({
    field,
    groups,
}: Readonly<{
    field: Readonly<PdfFormField>;
    groups: ReadonlyArray<PdfFormFieldGroup<Field>>;
}>) {
    return field.groupId && pdfFormFieldConfig[field.type].canGroup
        ? groups.find((group) => group.id === field.groupId)
        : undefined;
}

/**
 * Every field in the given field's group, including the field itself. A field in no group is in a
 * group of its own.
 *
 * @category Internal
 */
export function getPdfFormFieldGroup<const Field extends Readonly<PdfFormField>>({
    field,
    groups,
}: Readonly<{
    field: Field;
    groups: ReadonlyArray<PdfFormFieldGroup<Field>>;
}>) {
    return (
        findPdfFormFieldGroup({
            field,
            groups,
        })?.fields || [field]
    );
}
