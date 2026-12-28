import {assertWrap} from '@augment-vir/assert';
import {
    mergeDefinedProperties,
    omitObjectKeys,
    randomString,
    type PartialWithUndefined,
} from '@augment-vir/common';
import {
    css,
    defineElement,
    defineElementEvent,
    html,
    keyed,
    listen,
    nothing,
    onDomCreated,
    repeat,
} from 'element-vir';
import {ViraButton, ViraColorVariant, ViraModal, viraShadows, viraTheme} from 'vira';
import {canPdfFormAssigneeFill} from './pdf-form-assignee.js';
import {pdfFormCssVars} from './pdf-form-css-vars.js';
import {buildPdfFormFieldGroupBoxCss} from './pdf-form-field-group-box.js';
import {
    getPdfFormFieldGroup,
    getPdfFormFieldGroups,
    pdfFormFieldConfig,
    type PdfFormField,
} from './pdf-form-field.js';
import {
    findUnfilledRequiredPdfFormFields,
    isPdfFormFieldFilled,
    setPdfFormFieldValue,
    type PdfFormValues,
} from './pdf-form-value.js';
import {toPdfSourceKey} from './pdf-source.js';
import {
    defaultPdfVirFillableFieldI18n,
    PdfVirFillableField,
} from './pdf-vir-fillable-field.element.js';
import {pdfVirScrollContainerClass} from './pdf-vir-scroll-container.js';
import {
    defaultPdfVirSignatureAdoptI18n,
    PdfVirSignatureAdopt,
} from './pdf-vir-signature-adopt.element.js';
import {
    PdfScrollResult,
    PdfVir,
    scrollPdfToPage,
    type PdfPagesSeenEventDetail,
    type PdfVirInputs,
} from './pdf-vir.element.js';

/**
 * Inputs for {@link PdfVirFormFiller}. Everything except the form inputs is passed straight through
 * to the inner {@link PdfVir}.
 *
 * @category Internal
 */
export type PdfVirFormFillerInputs = Omit<PdfVirInputs, 'renderPageOverlay'> & {
    /** The fields to fill out, usually the output of `PdfVirFormEditor`. */
    fields: ReadonlyArray<Readonly<PdfFormField>>;
    values: Readonly<PdfFormValues>;
} & PartialWithUndefined<{
        /**
         * The name the signer has already adopted, which clicking a signature or initials field
         * stamps. While this is `undefined`, clicking one of those fields first asks the signer to
         * adopt a name.
         */
        adoptedSignerName: string;
        /**
         * Stops the built-in prompt from opening so the consumer can show their own on
         * `signerNameRequest`. The filler does not stamp the clicked field once the name arrives:
         * to fill it, add `pdfFormFieldConfig[field.type].getStampText(name)` to `values` for the
         * field from the event.
         */
        useExternalSignaturePrompt: boolean;
        /**
         * The `PdfFormAssignee.id` of who is filling the form. Fields assigned to anyone else are
         * not shown at all. Fields without an assignee can be filled by anyone. Omit to show and
         * let every field be filled.
         */
        assigneeId: string;
        /**
         * The `PdfFormField.id` of each field to show without letting it be filled, such as ones
         * already filled by someone else. These show even when they are assigned to someone other
         * than `assigneeId`. Listing any field of a group covers the whole group. They never count
         * as required, and the navigation bar skips them.
         */
        readOnlyFieldIds: ReadonlyArray<string>;
        /**
         * Overrides for any of the strings this element renders. Omitted entries keep their
         * {@link defaultPdfVirFormFillerI18n} value.
         */
        i18n: Readonly<PartialWithUndefined<PdfVirFormFillerI18n>>;
    }>;

/**
 * Every piece of text {@link PdfVirFormFiller} renders, so that a consumer can translate or reword
 * it through the `i18n` input.
 *
 * @category Internal
 */
export type PdfVirFormFillerI18n = typeof defaultPdfVirFormFillerI18n;

/**
 * The text {@link PdfVirFormFiller} renders when its `i18n` input leaves an entry out.
 *
 * @category Internal
 */
export const defaultPdfVirFormFillerI18n = {
    adoptSignatureTitle: 'Adopt your signature',
    previousField: 'Previous',
    nextField: 'Next',
    /** The accessible name of the bar that steps through the fields. */
    fieldNavigationLabel: 'Form fields',
    /** Shown in place of `fieldPosition` before the signer has gone to any field. */
    fieldCount(fieldCount: number) {
        return `${fieldCount} field${fieldCount === 1 ? '' : 's'}`;
    },
    /** Shows which field the signer is on, counting only the fields they can fill. */
    fieldPosition({position, fieldCount}: Readonly<{position: number; fieldCount: number}>) {
        return `Field ${position} of ${fieldCount}`;
    },
    /** Counts the signer's required fields that are still empty, with each group counted once. */
    requiredFieldsLeft(count: number) {
        return count ? `${count} required left` : 'All required fields filled';
    },
    ...defaultPdfVirSignatureAdoptI18n,
    ...defaultPdfVirFillableFieldI18n,
};

/**
 * Fills out a form built with `PdfVirFormEditor`. Clicking a stamped field clears it. Required
 * fields that are still empty get a dashed red border. Once the PDF loads, the viewer jumps to the
 * first empty required field if there is one, unless `initialScrollPosition` is set. A bar below
 * the PDF steps through the fields the signer can fill, page by page in the order of `fields`, with
 * each group as one step. Next stays disabled until the current required field or group is filled.
 * `valuesChange` carries the required fields that are still empty after the edit. Before any edit,
 * use `findUnfilledRequiredPdfFormFields` on the same `fields`, `values`, and `assigneeId` to get
 * them, leaving out any `readOnlyFieldIds` fields and the rest of their groups.
 *
 * Controlled: every edit only emits `valuesChange` with the full new values, and adopting a name
 * only emits `signerNameAdopt`. Nothing changes on screen until those are passed back in as
 * `values` and `adoptedSignerName`.
 *
 * @category Main
 */
export const PdfVirFormFiller = defineElement<PdfVirFormFillerInputs>()({
    tagName: 'pdf-vir-form-filler',
    styles: css`
        :host {
            display: flex;
            flex-direction: column;
            gap: 8px;
            box-sizing: border-box;
            min-height: 0;
        }

        .field-navigation {
            display: flex;
            align-items: center;
            align-self: center;
            gap: 16px;
            padding: 12px 16px;
            border-radius: 12px;
            background-color: ${viraTheme.colors['theme-default'].background.value};
            color: ${viraTheme.colors['theme-default'].foreground.value};
            white-space: nowrap;
            ${viraShadows.menuShadow}
        }

        .field-navigation-status {
            display: flex;
            flex-direction: column;
            align-items: center;
            font-size: 13px;
        }

        .required-left {
            color: ${viraTheme.colors['vira-grey-foreground-placeholder'].foreground.value};
        }

        ${PdfVir} {
            flex-grow: 1;
            min-height: 0;
            /* Drop the viewer's default fixed size so it stretches to this host's size. */
            width: auto;
            height: auto;
        }
    `,
    events: {
        valuesChange: defineElementEvent<{
            values: PdfFormValues;
            /**
             * The required fields that `assigneeId` can fill and that are still empty in `values`,
             * from `findUnfilledRequiredPdfFormFields`. Empty once the form is complete.
             */
            unfilledRequiredFields: Readonly<PdfFormField>[];
        }>(),
        signerNameAdopt: defineElementEvent<string>(),
        /**
         * Fired with the clicked field when a signature or initials field is clicked while there is
         * no `adoptedSignerName` yet, whether or not `useExternalSignaturePrompt` is set.
         */
        signerNameRequest: defineElementEvent<Readonly<PdfFormField>>(),
        /** Forwarded from the inner `PdfVir`. */
        pagesSeen: defineElementEvent<PdfPagesSeenEventDetail>(),
    },
    state() {
        return {
            /**
             * Changes each time this element is inserted, which resets this state. Keying the
             * template on it rebuilds the contents too, so that every `onDomCreated` runs again.
             */
            mountKey: randomString(),
            /** The field that gets stamped once the open signature prompt is adopted. */
            adoptingFieldId: undefined as undefined | string,
            /** The field that the navigation bar last went to or that was last focused. */
            currentFieldId: undefined as undefined | string,
            /**
             * Set once the PDF loads. Fields on pages past its last are left out of the navigation.
             * Ignored once `sourceKey` isn't the current PDF's.
             */
            loadedPdf: undefined as undefined | {sourceKey: string; pageCount: number},
            /**
             * Counts calls to `goToField`, so that one still waiting on a scroll can tell that a
             * newer one has taken over.
             */
            navigationCount: {
                current: 0,
            },
            viewer: {
                current: undefined as undefined | (typeof PdfVir)['InstanceType'],
            },
        };
    },
    render({inputs, state, updateState, dispatch, events}) {
        const i18n = mergeDefinedProperties(defaultPdfVirFormFillerI18n, inputs.i18n);

        function emitValues(values: PdfFormValues) {
            dispatch(
                new events.valuesChange({
                    detail: {
                        values,
                        unfilledRequiredFields: findUnfilledRequiredPdfFormFields({
                            fields: fillableFields,
                            values,
                        }),
                    },
                }),
            );
        }

        function stampField(field: Readonly<PdfFormField>, signerName: string) {
            const stampText = pdfFormFieldConfig[field.type].getStampText?.(signerName);
            if (stampText) {
                emitValues({
                    ...inputs.values,
                    [field.id]: stampText,
                });
            }
        }

        function handleStampRequest(field: Readonly<PdfFormField>) {
            if (
                isPdfFormFieldFilled({
                    field,
                    values: inputs.values,
                })
            ) {
                emitValues(omitObjectKeys(inputs.values, [field.id]));
            } else if (inputs.adoptedSignerName) {
                stampField(field, inputs.adoptedSignerName);
            } else {
                dispatch(
                    new events.signerNameRequest({
                        detail: field,
                    }),
                );
                if (!inputs.useExternalSignaturePrompt) {
                    updateState({
                        adoptingFieldId: field.id,
                    });
                }
            }
        }

        const sortedFields = inputs.fields.toSorted((first, second) => {
            return first.pageNumber - second.pageNumber;
        });
        const groups = getPdfFormFieldGroups(sortedFields);
        const readOnlyFields = sortedFields.filter((field) => {
            return getPdfFormFieldGroup({
                field,
                groups,
            }).some((member) => inputs.readOnlyFieldIds?.includes(member.id));
        });
        const fillableFields = sortedFields.filter((field) => {
            return (
                !readOnlyFields.includes(field) &&
                canPdfFormAssigneeFill({
                    field,
                    assigneeId: inputs.assigneeId,
                })
            );
        });
        const adoptingField = fillableFields.find((field) => field.id === state.adoptingFieldId);
        const unfilledRequiredFields = findUnfilledRequiredPdfFormFields({
            fields: fillableFields,
            values: inputs.values,
        });
        const {navigationStops, unfilledStops} = getNavigationStops(
            state.loadedPdf?.sourceKey === toPdfSourceKey(inputs.pdfSource)
                ? state.loadedPdf.pageCount
                : 0,
        );
        const currentField = fillableFields.find((field) => field.id === state.currentFieldId);
        const currentStopFields = currentField
            ? getPdfFormFieldGroup({
                  field: currentField,
                  groups,
              })
            : [];
        const currentIndex = currentStopFields[0]
            ? navigationStops.indexOf(currentStopFields[0])
            : -1;
        const isCurrentStopUnfilled = currentStopFields.some((member) => {
            return unfilledRequiredFields.includes(member);
        });
        const isCurrentStopGroup = currentStopFields.length > 1;
        /** Before any field is current, Next starts at the first stop that still needs filling. */
        const nextStop =
            currentIndex === -1
                ? unfilledStops[0] || navigationStops[0]
                : isCurrentStopUnfilled
                  ? undefined
                  : navigationStops[currentIndex + 1];

        /** Each group is a single stop, at its first field. */
        function getNavigationStops(pageCount: number) {
            const stops = fillableFields.filter((field) => {
                return (
                    field.pageNumber <= pageCount &&
                    getPdfFormFieldGroup({
                        field,
                        groups,
                    })[0]?.id === field.id
                );
            });

            return {
                navigationStops: stops,
                unfilledStops: stops.filter((stop) => {
                    return getPdfFormFieldGroup({
                        field: stop,
                        groups,
                    }).some((member) => unfilledRequiredFields.includes(member));
                }),
            };
        }

        function findFieldElement(fieldId: string) {
            return [
                ...(state.viewer.current?.shadowRoot.querySelectorAll(
                    PdfVirFillableField.tagName,
                ) || []),
            ].find((element) => {
                return (
                    element instanceof PdfVirFillableField &&
                    element.instanceInputs.field.id === fieldId
                );
            });
        }

        /** Needs clicks as well as focus: Safari doesn't focus a button when it's clicked. */
        function makeFieldCurrent(field: Readonly<PdfFormField>) {
            if (state.currentFieldId !== field.id && fillableFields.includes(field)) {
                updateState({
                    currentFieldId: field.id,
                });
            }
        }

        async function goToField(field: Readonly<PdfFormField> | undefined) {
            if (field && (await scrollToField(field))) {
                findFieldElement(field.id)
                    ?.shadowRoot?.querySelector<HTMLElement>('button, input')
                    ?.focus({
                        preventScroll: true,
                    });
            }
        }

        /**
         * Makes the field current and scrolls it to the middle of the viewer. Only the viewer
         * scrolls: `scrollIntoView` would scroll the page around the viewer too. Returns whether it
         * got there.
         */
        async function scrollToField(field: Readonly<PdfFormField>) {
            const viewer = state.viewer.current;
            if (!viewer) {
                return false;
            }
            state.navigationCount.current++;
            const navigationNumber = state.navigationCount.current;
            updateState({
                currentFieldId: field.id,
            });
            /* A field on a page that isn't mounted has no element to scroll to yet. */
            if (!findFieldElement(field.id)) {
                const scrollResult = await scrollPdfToPage({
                    element: viewer,
                    pageNumber: field.pageNumber,
                    pageOffset: field.y,
                });
                if (
                    scrollResult !== PdfScrollResult.Scrolled ||
                    navigationNumber !== state.navigationCount.current
                ) {
                    return false;
                }
            }
            const fieldElement = findFieldElement(field.id);
            const scrollContainer = fieldElement?.closest(`.${pdfVirScrollContainerClass}`);
            if (!fieldElement || !scrollContainer) {
                return false;
            }
            const fieldRect = fieldElement.getBoundingClientRect();
            const containerRect = scrollContainer.getBoundingClientRect();
            scrollContainer.scrollBy({
                left:
                    fieldRect.left +
                    fieldRect.width / 2 -
                    (containerRect.left + containerRect.width / 2),
                top:
                    fieldRect.top +
                    fieldRect.height / 2 -
                    (containerRect.top + containerRect.height / 2),
            });
            return true;
        }

        /** Outlines the part of the current group that is on the given page. */
        function renderCurrentGroupBox(pageNumber: number) {
            const boxCss = isCurrentStopGroup
                ? buildPdfFormFieldGroupBoxCss({
                      fields: currentStopFields,
                      pageNumber,
                  })
                : undefined;
            if (!boxCss) {
                return nothing;
            }

            return html`
                <div
                    style=${css`
                        ${boxCss}
                        border: 2px solid ${pdfFormCssVars['pdf-vir-field-accent-color'].value};
                    `}
                ></div>
            `;
        }

        function renderFieldNavigation() {
            if (!navigationStops.length) {
                return nothing;
            }

            return html`
                <nav class="field-navigation" aria-label=${i18n.fieldNavigationLabel}>
                    <${ViraButton.assign({
                        text: i18n.previousField,
                        color: ViraColorVariant.Neutral,
                        isDisabled: currentIndex <= 0,
                    })}
                        ${listen('click', async () => {
                            if (currentIndex > 0) {
                                await goToField(navigationStops[currentIndex - 1]);
                            }
                        })}
                    ></${ViraButton}>
                    <div class="field-navigation-status" aria-live="polite">
                        <span>
                            ${currentIndex === -1
                                ? i18n.fieldCount(navigationStops.length)
                                : i18n.fieldPosition({
                                      position: currentIndex + 1,
                                      fieldCount: navigationStops.length,
                                  })}
                        </span>
                        <span class="required-left">
                            ${i18n.requiredFieldsLeft(
                                /* A field past the last page still keeps the form incomplete. */
                                getNavigationStops(Infinity).unfilledStops.length,
                            )}
                        </span>
                    </div>
                    <${ViraButton.assign({
                        text: i18n.nextField,
                        isDisabled: !nextStop,
                    })}
                        ${listen('click', async () => {
                            await goToField(nextStop);
                        })}
                    ></${ViraButton}>
                </nav>
            `;
        }

        return keyed(
            state.mountKey,
            html`
                <${PdfVir.assign({
                    ...omitObjectKeys(inputs, [
                        'fields',
                        'values',
                        'adoptedSignerName',
                        'useExternalSignaturePrompt',
                        'assigneeId',
                        'readOnlyFieldIds',
                        'i18n',
                    ]),
                    renderPageOverlay({pageNumber}) {
                        return html`
                            <div
                                style=${css`
                                    position: absolute;
                                    inset: 0;
                                `}
                            >
                                ${renderCurrentGroupBox(pageNumber)}
                                ${repeat(
                                    inputs.fields.filter((field) => {
                                        return (
                                            field.pageNumber === pageNumber &&
                                            (fillableFields.includes(field) ||
                                                readOnlyFields.includes(field))
                                        );
                                    }),
                                    (field) => field.id,
                                    (field) => {
                                        return html`
                                            <${PdfVirFillableField.assign({
                                                field,
                                                groups,
                                                values: inputs.values,
                                                isReadOnly: readOnlyFields.includes(field),
                                                isCurrent:
                                                    !isCurrentStopGroup &&
                                                    field.id === state.currentFieldId,
                                                i18n,
                                            })}
                                                ${listen('focusin', () => {
                                                    makeFieldCurrent(field);
                                                })}
                                                ${listen('click', () => {
                                                    makeFieldCurrent(field);
                                                })}
                                                ${listen(
                                                    PdfVirFillableField.events.valueChange,
                                                    (event) => {
                                                        const newValues = setPdfFormFieldValue({
                                                            field,
                                                            groups,
                                                            values: inputs.values,
                                                            value: event.detail,
                                                        });
                                                        if (newValues) {
                                                            emitValues(newValues);
                                                        }
                                                    },
                                                )}
                                                ${listen(
                                                    PdfVirFillableField.events.stampRequest,
                                                    () => {
                                                        handleStampRequest(field);
                                                    },
                                                )}
                                            ></${PdfVirFillableField}>
                                        `;
                                    },
                                )}
                            </div>
                        `;
                    },
                })}
                    ${onDomCreated((element) => {
                        state.viewer.current = assertWrap.instanceOf(element, PdfVir);
                    })}
                    ${listen(PdfVir.events.pdfLoad, async (event) => {
                        updateState({
                            loadedPdf: {
                                sourceKey: toPdfSourceKey(event.detail.pdfSource),
                                pageCount: event.detail.pageCount,
                            },
                        });
                        const firstUnfilledStop = getNavigationStops(event.detail.pageCount)
                            .unfilledStops[0];
                        if (firstUnfilledStop && !inputs.initialScrollPosition) {
                            await scrollToField(firstUnfilledStop);
                        }
                    })}
                    ${listen(PdfVir.events.pagesSeen, (event) => {
                        dispatch(
                            new events.pagesSeen({
                                detail: event.detail,
                            }),
                        );
                    })}
                ></${PdfVir}>
                ${renderFieldNavigation()}
                <${ViraModal.assign({
                    open: !!adoptingField,
                    modalTitle: i18n.adoptSignatureTitle,
                })}
                    ${listen(ViraModal.events.modalClose, () => {
                        updateState({
                            adoptingFieldId: undefined,
                        });
                    })}
                >
                    ${adoptingField
                        ? html`
                              <${PdfVirSignatureAdopt.assign({
                                  i18n,
                              })}
                                  ${listen(PdfVirSignatureAdopt.events.signerNameAdopt, (event) => {
                                      dispatch(
                                          new events.signerNameAdopt({
                                              detail: event.detail,
                                          }),
                                      );
                                      stampField(adoptingField, event.detail);
                                      updateState({
                                          adoptingFieldId: undefined,
                                      });
                                  })}
                              ></${PdfVirSignatureAdopt}>
                          `
                        : nothing}
                </${ViraModal}>
            `,
        );
    },
});
