"use client";

import * as React from "react";
import { useState, useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { submitFormResponseAction } from "@/app/actions/forms";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { FormField, FormSchema } from "@/lib/schema";
import { formatDateTimeBE } from "@/lib/date-utils";
import { getFileUrl } from "@/components/Images";
import NextImage from "next/image";
import { FormFieldRenderer } from "@/components/FormFieldRenderer";
import { fieldDisplayLabel, formDisplayName, isInformationField, validateLinkedInAnswer } from "@/lib/form-fields";
import { userFacingFormSubmitErrorMessage } from "@/lib/form-submit-errors";
import { toast } from "sonner";
import type { MasterDegreeChoices } from "@/lib/utils/master-degree-options";

/** False while server rendering and hydrating, true after. */
const subscribeNever = () => () => {};
function useIsClient() {
  return useSyncExternalStore(subscribeNever, () => true, () => false);
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter((word) => word.length > 0).length;
}
export type CompanyForm = {
  id: string;
  name: string;
  /** Shown as the title instead of the internal `name`, when set. */
  display_name?: string | null;
  slug: string;
  description?: string;
  metadata?: {
    deadline?: string;
    max_entries?: number;
    is_company_form?: boolean;
    is_compulsory?: boolean;
    event_id?: string;
    option_ids?: string[];
    send_company_form_email?: boolean;
    company_form_email_subject?: string;
    company_form_email_content?: string;
    [key: string]: unknown;
  };
  activeVersion: {
    id: string;
    version_number: number;
    schema: FormSchema;
  };
};

/** The signed-in rep, from the session. */
export type CompanyFormRep = {
  company: { id: string; name: string };
  name: string;
  email: string;
};

/** The rep's company's latest answer to this form, which the page opens prefilled with. */
export type CompanyFormExistingResponse = {
  data: Record<string, unknown>;
  submitter_first_name: string | null;
  submitter_last_name: string | null;
  submitter_email: string | null;
};

/** A company a visitor who is not signed in can pick, and whether it may fill this form in. */
export type CompanyChoice = { id: string; name: string; eligible: boolean };

/**
 * A company form. page.tsx loads everything on the server -- the event, the
 * form, the signed-in rep and their latest response, or the company list for a
 * visitor who is not signed in. This page used to fetch them itself after
 * hydrating: up to eight server actions in a row, which Next runs one at a
 * time, and for a rep the whole chain twice (once before /api/user/check had
 * answered, downloading every company of the event, then again).
 */
export function CompanyFormClient({
  eventId,
  slug,
  eventName,
  form,
  rep,
  existingResponse: initialResponse,
  companies,
  masterDegrees,
}: {
  eventId: string;
  slug: string;
  eventName: string | null;
  form: CompanyForm | null;
  rep: CompanyFormRep | null;
  existingResponse: CompanyFormExistingResponse | null;
  companies: CompanyChoice[];
  /** The options of its master-degrees questions, loaded by page.tsx (BR-69). */
  masterDegrees: MasterDegreeChoices | null;
}) {
  const router = useRouter();
  // formatDateTimeBE() formats in the local time zone, so the server (UTC in
  // the container) and a Belgian browser would print a different deadline and
  // break hydration. Deadlines are printed in the browser only.
  const isClient = useIsClient();

  const authCompanyId = rep?.company.id ?? null;
  const authUserName = rep?.name ?? null;
  const authUserEmail = rep?.email ?? null;
  const company = rep?.company ?? null;
  const availableCompanies = companies;
  const repNameParts = authUserName ? authUserName.trim().split(/\s+/) : [];

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formData, setFormData] = useState<Record<string, unknown>>(initialResponse?.data ?? {});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(company?.id ?? "");
  const [companySearchTerm, setCompanySearchTerm] = useState(company?.name ?? "");
  const [isCompanySearchOpen, setIsCompanySearchOpen] = useState(false);
  const [submitterFirstName, setSubmitterFirstName] = useState(
    repNameParts[0] || initialResponse?.submitter_first_name || ""
  );
  const [submitterLastName, setSubmitterLastName] = useState(
    repNameParts.slice(1).join(" ") || initialResponse?.submitter_last_name || ""
  );
  const [submitterEmail, setSubmitterEmail] = useState(authUserEmail || initialResponse?.submitter_email || "");
  const existingResponse = initialResponse;
  // A form with an earlier answer opens in edit mode, as student forms do.
  const [isEditing, setIsEditing] = useState(true);

  // A visitor who is not signed in picks their company; flag one that does not
  // hold any of the options this form is for.
  useEffect(() => {
    if (!form || !selectedCompanyId || authCompanyId) return;
    const chosen = availableCompanies.find((c) => c.id === selectedCompanyId);
    if (!chosen) return;
    setErrors((prev) => {
      const next = { ...prev };
      if (chosen.eligible) delete next.company;
      else next.company = "Your company does not have the required options for this form";
      return next;
    });
  }, [selectedCompanyId, form, authCompanyId, availableCompanies]);

  // Close company search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.company-search-container')) {
        setIsCompanySearchOpen(false);
      }
    };

    if (isCompanySearchOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isCompanySearchOpen]);
  const validateForm = () => {
    const newErrors: Record<string, string> = {};
    
    if (!form) return null;

    // If not logged in, require company selection and submitter info
    if (!authCompanyId) {
      if (!selectedCompanyId) {
        newErrors.company = "Please select your company";
      }
      if (!submitterFirstName.trim()) {
        newErrors.submitterFirstName = "Your first name is required";
      }
      if (!submitterLastName.trim()) {
        newErrors.submitterLastName = "Your last name is required";
      }
      if (!submitterEmail.trim()) {
        newErrors.submitterEmail = "Your email is required";
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail)) {
        newErrors.submitterEmail = "Please enter a valid email address";
      }
    }

    let normalized = formData;
    form.activeVersion.schema.fields.forEach((field) => {
      // An information block has no answer, so it can never be missing.
      if (field.required && !isInformationField(field)) {
        const value = formData[field.name];
        if (!value || (Array.isArray(value) && value.length === 0)) {
          newErrors[field.name] = `${fieldDisplayLabel(field)} is required`;
        }
      }
      
      // Validate word limit for textarea fields
      if (field.type === "textarea" && field.validation?.wordLimit) {
        const value = formData[field.name] as string;
        if (value) {
          const wordCount = countWords(value);
          if (wordCount > field.validation.wordLimit) {
            newErrors[field.name] = `${fieldDisplayLabel(field)} exceeds the word limit of ${field.validation.wordLimit} words (${wordCount} words entered)`;
          }
        }
      }

      // LinkedIn profile URL: add a missing https:// (BR-71), then check the shape
      if (field.type === "linkedin" && formData[field.name]) {
        const result = validateLinkedInAnswer(field, formData[field.name]);
        if (!result.ok) {
          newErrors[field.name] = result.error;
        } else if (result.value !== formData[field.name]) {
          normalized = { ...normalized, [field.name]: result.value };
        }
      }
    });

    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return null;
    // Show the corrected links in the form as well as submitting them.
    if (normalized !== formData) setFormData(normalized);
    return normalized;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validData = validateForm();
    if (!form || !validData) {
      return;
    }

    // Check deadline
    if (form.metadata?.deadline) {
      const deadline = new Date(form.metadata.deadline);
      const now = new Date();
      if (now > deadline) {
        toast.error(`This form's deadline has passed. The deadline was ${formatDateTimeBE(deadline)}.`);
        return;
      }
    }

    setSubmitNotice(null);
    setSubmitting(true);
    try {
      // Prepare submission data (without company/submitter info - those go as separate params)
      const submissionData = { ...validData };

      // Extract first and last name from logged-in user name or form fields
      let firstName: string | undefined;
      let lastName: string | undefined;
      if (authUserName) {
        const nameParts = authUserName.trim().split(/\s+/);
        firstName = nameParts[0] || undefined;
        lastName = nameParts.slice(1).join(' ') || undefined;
      } else if (submitterFirstName || submitterLastName) {
        firstName = submitterFirstName || undefined;
        lastName = submitterLastName || undefined;
      }

      await submitFormResponseAction({
        form_version_id: form.activeVersion.id,
        user_id: undefined, // We don't have user.id in public route
        data: submissionData,
        company_id: authCompanyId || selectedCompanyId || company?.id || undefined,
        submitter_first_name: firstName || submitterFirstName || undefined,
        submitter_last_name: lastName || submitterLastName || undefined,
        submitter_email: authUserEmail || submitterEmail || undefined,
      });

      // After a successful submission, consider this the latest response
      setSubmitted(true);
    } catch (error) {
      console.error("Error submitting form:", error);
      setSubmitNotice(userFacingFormSubmitErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleFieldChange = (fieldName: string, value: unknown) => {
    setSubmitNotice(null);
    setFormData((prev) => ({ ...prev, [fieldName]: value }));
    // Clear error for this field
    if (errors[fieldName]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[fieldName];
        return newErrors;
      });
    }
  };

  if (!form || !eventName) {
    return (
      <div className="container mx-auto p-8">
        <Card>
          <CardContent className="pt-6">
            <div className="text-center py-12">
              <h2 className="text-2xl font-bold mb-2">Form Not Found</h2>
              <p className="text-muted-foreground mb-4">
                The form you&apos;re looking for doesn&apos;t exist or is not available for your company.
              </p>
              <Button onClick={() => router.push("/")}>Go Home</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="container mx-auto p-8">
        <Card>
          <CardContent className="pt-6">
            <div className="text-center py-12">
              <CheckCircle2 className="h-16 w-16 text-green-500 mx-auto mb-4" />
              <h2 className="text-2xl font-bold mb-2">Thank You!</h2>
              <p className="text-muted-foreground mb-4">
                Your response has been submitted successfully.
              </p>
              <Button onClick={() => router.push("/dashboard")}>Go to Dashboard</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isDeadlinePassed = form.metadata?.deadline
    ? new Date(form.metadata.deadline) < new Date()
    : false;

  return (
    <div className="container mx-auto p-8 max-w-3xl">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <CardTitle className="text-2xl">{formDisplayName(form, form.metadata)}</CardTitle>
              {form.description && (
                <CardDescription className="mt-2">{form.description}</CardDescription>
              )}
              <CardDescription className="mt-1">Event: {eventName}</CardDescription>
              {form.metadata?.deadline && (
                <div className="mt-2">
                  <Badge variant="secondary">
                    Deadline: {isClient ? formatDateTimeBE(form.metadata.deadline) : "…"}
                    {isDeadlinePassed && " (Passed)"}
                  </Badge>
                </div>
              )}
            </div>
            {existingResponse && !isEditing && !isDeadlinePassed && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsEditing(true)}
                className="shrink-0"
              >
                Edit response
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isDeadlinePassed && form.metadata?.deadline && (
            <div className="mb-4 p-4 bg-muted border border-border rounded-md">
              <p className="text-muted-foreground">
                This form&apos;s deadline has passed. Submissions are no longer accepted. The deadline was {isClient ? formatDateTimeBE(form.metadata.deadline) : "…"}.
              </p>
            </div>
          )}
          {submitNotice && (
            <div
              role="alert"
              className="mb-4 p-4 rounded-md border border-amber-200 bg-amber-50 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
            >
              {submitNotice}
            </div>
          )}
          {/* Show message if not logged in but company has already submitted */}
          {!authCompanyId && existingResponse && (
            <div className="mb-4 p-6 bg-muted/50 border border-border rounded-md text-center">
              <p className="text-muted-foreground mb-4">
                Please log in to view or edit your response.
              </p>
              <Button asChild>
                <Link href={`/login?redirectTo=${encodeURIComponent(`/forms/company/${eventId}/${slug}`)}`}>Log in</Link>
              </Button>
            </div>
          )}
          {(!existingResponse || authCompanyId) && (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Company info display for logged-in users */}
            {authCompanyId && company && (
              <div className="space-y-2 p-4 border rounded-md bg-muted/30">
                <h3 className="font-semibold text-sm">Company Information</h3>
                <div className="space-y-2 text-sm">
                  <div>
                    <span className="text-muted-foreground">Company:</span>
                    <span className="ml-2 font-medium">{company.name}</span>
                  </div>
                  {existingResponse ? (
                    // If there's an existing response, show "Submitted by"
                    authUserName && (
                      <div>
                        <span className="text-muted-foreground">Submitted by:</span>
                        <span className="ml-2 font-medium">{authUserName}</span>
                      </div>
                    )
                  ) : (
                    // If no existing response, show "Submitter name" and "Submitter email" separately
                    <>
                      {authUserName && (
                        <div>
                          <span className="text-muted-foreground">Submitter name:</span>
                          <span className="ml-2 font-medium">{authUserName}</span>
                        </div>
                      )}
                      {(authUserEmail || submitterEmail) && (
                        <div>
                          <span className="text-muted-foreground">Submitter email:</span>
                          <span className="ml-2 font-medium">{authUserEmail || submitterEmail}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
            
            {/* Company selection and submitter info for non-logged-in users */}
            {/* Show only if user is NOT logged in as a company rep (same logic as dashboard) */}
            {!authCompanyId && (
              <div className="space-y-4 p-4 border rounded-md bg-muted/50">
                <h3 className="font-semibold">Company Information</h3>
                <div className="space-y-2">
                  <Label htmlFor="company-select">Company *</Label>
                  <div className="relative company-search-container">
                    <Input
                      id="company-select"
                      value={companySearchTerm}
                      onChange={(e) => {
                        setCompanySearchTerm(e.target.value);
                        setIsCompanySearchOpen(true);
                        // If the search term matches a company name exactly, select it
                        const matchingCompany = availableCompanies.find(
                          (c) => c.name.toLowerCase() === e.target.value.toLowerCase()
                        );
                        if (matchingCompany) {
                          setSelectedCompanyId(matchingCompany.id);
                        } else if (selectedCompanyId) {
                          // Clear selection if search doesn't match selected company
                          const selectedCompany = availableCompanies.find((c) => c.id === selectedCompanyId);
                          if (!selectedCompany || !selectedCompany.name.toLowerCase().includes(e.target.value.toLowerCase())) {
                            setSelectedCompanyId("");
                          }
                        }
                        if (errors.company) {
                          setErrors((prev) => {
                            const newErrors = { ...prev };
                            delete newErrors.company;
                            return newErrors;
                          });
                        }
                      }}
                      onFocus={() => setIsCompanySearchOpen(true)}
                      placeholder="Search and select your company..."
                      className={errors.company ? "border-destructive" : ""}
                    />
                    {isCompanySearchOpen && availableCompanies.length > 0 && (
                      <div className="absolute z-50 w-full mt-1 bg-white border border-border rounded-md shadow-lg max-h-60 overflow-auto">
                        {availableCompanies
                          .filter((company) =>
                            company.name.toLowerCase().includes(companySearchTerm.toLowerCase())
                          )
                          .map((company) => (
                            <button
                              key={company.id}
                              type="button"
                              className="w-full text-left px-4 py-2 hover:bg-muted cursor-pointer"
                              onClick={() => {
                                setSelectedCompanyId(company.id);
                                setCompanySearchTerm(company.name);
                                setIsCompanySearchOpen(false);
                                if (errors.company) {
                                  setErrors((prev) => {
                                    const newErrors = { ...prev };
                                    delete newErrors.company;
                                    return newErrors;
                                  });
                                }
                              }}
                            >
                              {company.name}
                            </button>
                          ))}
                        {availableCompanies.filter((company) =>
                          company.name.toLowerCase().includes(companySearchTerm.toLowerCase())
                        ).length === 0 && (
                          <div className="px-4 py-2 text-sm text-muted-foreground">
                            No companies found
                          </div>
                        )}
                      </div>
                    )}
                    {selectedCompanyId && (
                      <input type="hidden" name="company_id" value={selectedCompanyId} />
                    )}
                  </div>
                  {errors.company && (
                    <p className="text-sm text-destructive">{errors.company}</p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="submitter-first-name">First Name *</Label>
                    <Input
                      id="submitter-first-name"
                      value={submitterFirstName}
                      onChange={(e) => {
                        setSubmitterFirstName(e.target.value);
                        if (errors.submitterFirstName) {
                          setErrors((prev) => {
                            const newErrors = { ...prev };
                            delete newErrors.submitterFirstName;
                            return newErrors;
                          });
                        }
                      }}
                      className={errors.submitterFirstName ? "border-destructive" : ""}
                    />
                    {errors.submitterFirstName && (
                      <p className="text-sm text-destructive">{errors.submitterFirstName}</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="submitter-last-name">Last Name *</Label>
                    <Input
                      id="submitter-last-name"
                      value={submitterLastName}
                      onChange={(e) => {
                        setSubmitterLastName(e.target.value);
                        if (errors.submitterLastName) {
                          setErrors((prev) => {
                            const newErrors = { ...prev };
                            delete newErrors.submitterLastName;
                            return newErrors;
                          });
                        }
                      }}
                      className={errors.submitterLastName ? "border-destructive" : ""}
                    />
                    {errors.submitterLastName && (
                      <p className="text-sm text-destructive">{errors.submitterLastName}</p>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="submitter-email">Your Email *</Label>
                  <Input
                    id="submitter-email"
                    type="email"
                    value={submitterEmail}
                    onChange={(e) => {
                      setSubmitterEmail(e.target.value);
                      if (errors.submitterEmail) {
                        setErrors((prev) => {
                          const newErrors = { ...prev };
                          delete newErrors.submitterEmail;
                          return newErrors;
                        });
                      }
                    }}
                    className={errors.submitterEmail ? "border-destructive" : ""}
                  />
                  {errors.submitterEmail && (
                    <p className="text-sm text-destructive">{errors.submitterEmail}</p>
                  )}
                </div>
              </div>
            )}

            {/* Form Fields */}
            {(() => {
              // Group fields by layout rows
              const rows: FormField[][] = [];
              let currentRow: FormField[] = [];
              let currentRowWidth = 0;

              form.activeVersion.schema.fields.forEach((field) => {
                const layout = field.layout || 'full';
                const width = layout === 'half' ? 0.5 : layout === 'third' ? 1/3 : layout === 'two-thirds' ? 2/3 : 1;

                if (currentRowWidth + width > 1 && currentRow.length > 0) {
                  rows.push(currentRow);
                  currentRow = [];
                  currentRowWidth = 0;
                }

                currentRow.push(field);
                currentRowWidth += width;

                if (currentRowWidth >= 1 || layout === 'full') {
                  rows.push(currentRow);
                  currentRow = [];
                  currentRowWidth = 0;
                }
              });

              if (currentRow.length > 0) {
                rows.push(currentRow);
              }

              const getColSpanClass = (layout: string) => {
                switch (layout) {
                  case 'half': return 'md:col-span-6';
                  case 'third': return 'md:col-span-4';
                  case 'two-thirds': return 'md:col-span-8';
                  default: return 'md:col-span-12';
                }
              };

              return rows.map((row, rowIndex) => (
                // A row of untitled inputs continues the titled field above it
                // ("Representative names" → one input per name), so pull it closer.
                <div key={`row-${rowIndex}`} className={`grid grid-cols-1 md:grid-cols-12 gap-4 ${rowIndex > 0 && row.every((f) => !f.label && !isInformationField(f)) ? "-mt-4" : ""}`}>
                  {row.map((field) => {
                    const layout = field.layout || 'full';
                    const imageUrl = field.image ? getFileUrl(field.image) : null;
                    
                    return (
                      <div key={field.id} className={`space-y-2 ${getColSpanClass(layout)}`}>
                        {field.label && (
                          // An information block has no input for its title to label.
                          <Label htmlFor={isInformationField(field) ? undefined : field.id}>
                            {field.label}
                            {field.required && !isInformationField(field) && <span className="text-destructive ml-1">*</span>}
                          </Label>
                        )}
                        {/* An information block shows its description itself, as rich text. */}
                        {field.description && !isInformationField(field) && (
                          <p className="text-sm text-muted-foreground">{field.description}</p>
                        )}
                        {imageUrl && (
                          <div className="relative w-full h-48 bg-muted rounded-md overflow-hidden border">
                            <NextImage
                              src={imageUrl}
                              alt={field.label || "Field image"}
                              fill
                              className="object-contain"
                            />
                          </div>
                        )}
                        <FormFieldRenderer
                          field={field}
                          value={formData[field.name]}
                          onChange={(value) => handleFieldChange(field.name, value)}
                          error={errors[field.name]}
                          disabled={isDeadlinePassed || (!!existingResponse && !isEditing)}
                          masterDegrees={masterDegrees}
                        />
                        {errors[field.name] && (
                          <p className="text-sm text-destructive">{errors[field.name]}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ));
            })()}

            {(!existingResponse || isEditing) && (
              <div className="flex justify-end gap-4 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (existingResponse && !submitting) {
                      // Reset to previously submitted data and exit edit mode
                      setFormData(existingResponse.data || {});
                      setIsEditing(false);
                    } else {
                      router.push("/dashboard");
                    }
                  }}
                >
                  {existingResponse ? "Cancel editing" : "Cancel"}
                </Button>
                <Button type="submit" disabled={submitting || isDeadlinePassed}>
                  {submitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    existingResponse ? "Save changes" : "Submit"
                  )}
                </Button>
              </div>
            )}
          </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

