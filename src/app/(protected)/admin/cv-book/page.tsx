"use client";

import * as React from "react";
import { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  fetchCVBooksAction,
  createCVBookAction,
  updateCVBookAction,
  deleteCVBookAction,
  fetchAcademicYearsAction,
  fetchFormsAction,
  getCVBookMappingFieldsAction,
  toggleCVBookActiveAction,
} from "@/app/actions/cv-book";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/admin/DataTable";
import type { ColumnConfig } from "@/components/admin/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Plus } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useUser } from "@/providers/UserProvider";
import type { CVBook, AcademicYear, Form } from "@/lib/schema";
import type { CVBookFormFields } from "@/lib/cv-book-mapping";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MoreHorizontal, Trash2, Pencil } from "lucide-react";
import { PageHeader } from "@/components/admin/PageHeader";
import { toast } from "sonner";
import { formatDateBE } from "@/lib/date-utils";
import { confirmDialog } from "@/components/confirm-dialog";
import { ImportCVBookDialog } from "./import-dialog";
import { FieldSelect, MappingWarnings } from "./mapping-fields";

const NO_FIELDS: CVBookFormFields = { fields: [], activeVersion: null };

type CVBookRow = CVBook & {
  year: AcademicYear;
  form: Form;
};

export default function AdminCVBookPage() {
  const { user } = useUser();
  const [refreshKey, setRefreshKey] = useState(0);
  
  if (!user?.admin) return <p>NO ACCESS</p>;

  const handleCVBookCreated = () => {
    setRefreshKey((prev) => prev + 1);
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <PageHeader
        title="CV Book Management"
        description="Manage CV Books per academic year"
        actions={
          <>
            <ImportCVBookDialog onImported={handleCVBookCreated} />
            <CreateCVBookDialog onCreated={handleCVBookCreated} />
          </>
        }
      />

      <CVBooksTable key={refreshKey} />
    </div>
  );
}

function CVBooksTable() {
  const router = useRouter();
  const [cvBooks, setCvBooks] = useState<CVBookRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingBook, setEditingBook] = useState<CVBookRow | null>(null);
  // ?edit=<id> opens that book's mapping, e.g. from the screening page's
  // "could not be shown" notice. Opened once, so reloading the list after a
  // save does not open it again.
  const searchParams = useSearchParams();
  const editParam = searchParams.get("edit");
  const openedFromLink = useRef<string | null>(null);

  useEffect(() => {
    if (!editParam || openedFromLink.current === editParam) return;
    const book = cvBooks.find((b) => String(b.id) === editParam);
    if (!book) return;
    openedFromLink.current = editParam;
    setEditingBook(book);
  }, [editParam, cvBooks]);

  const closeEditor = () => {
    setEditingBook(null);
    if (editParam) router.replace("/admin/cv-book", { scroll: false });
  };

  const loadCVBooks = async () => {
    setLoading(true);
    try {
      const data = await fetchCVBooksAction();
      // Transform the data to ensure proper typing
      const transformed = data.map((book) => ({
        ...book,
        year: typeof book.year === "string" ? { id: book.year } as AcademicYear : book.year,
        form: typeof book.form === "string" ? { id: book.form } as Form : book.form,
      })) as CVBookRow[];
      setCvBooks(transformed);
    } catch (error) {
      console.error("[CVBooksTable] Error loading CV books:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCVBooks();
  }, []);

  const handleDelete = async (id: string) => {
    if (!(await confirmDialog({ title: "Delete this CV Book?", description: "This cannot be undone.", confirmLabel: "Delete", destructive: true }))) {
      return;
    }

    const result = await deleteCVBookAction(id);
    if (result.success) {
      loadCVBooks();
    } else {
      toast.error(`Failed to delete CV Book: ${result.error}`);
    }
  };

  const handleToggleActive = async (id: string, active: boolean) => {
    const result = await toggleCVBookActiveAction(id, active);
    if (result.success) {
      loadCVBooks();
    } else {
      toast.error(`Failed to ${active ? 'publish' : 'unpublish'} CV Book: ${result.error}`);
    }
  };

  // The form-field mappings are setup detail; they start hidden and the
  // Columns menu brings them back.
  const fieldColumn = (key: keyof CVBookRow & string, label: string): ColumnConfig<CVBookRow> => ({
    key,
    label,
    defaultHidden: true,
    className: "font-mono text-xs text-muted-foreground",
  });

  const columns: ColumnConfig<CVBookRow>[] = [
    {
      key: "academicYear",
      label: "Academic year",
      value: (book) => (typeof book.year === "object" ? book.year?.name : null),
      render: (book) => (typeof book.year === "object" ? book.year?.name : null) || "Unknown",
      filter: true,
    },
    {
      key: "form",
      label: "Form",
      value: (book) => (typeof book.form === "object" ? book.form?.name : null),
      render: (book) => (typeof book.form === "object" ? book.form?.name : null) || "Unknown",
    },
    fieldColumn("student_first_name_field", "First name field"),
    fieldColumn("student_last_name_field", "Last name field"),
    fieldColumn("student_email_field", "Email field"),
    fieldColumn("student_study_field", "Study field"),
    fieldColumn("student_cv_field", "CV field"),
    {
      // `active` is the one switch that shows a book to companies.
      key: "active",
      label: "Status",
      value: (book) => (book.active ? "Published" : "Hidden"),
      filter: true,
      render: (book) => (
        <Badge variant={book.active ? "success" : "muted"}>{book.active ? "Published" : "Hidden"}</Badge>
      ),
    },
  ];

  const rowMenu = (book: CVBookRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="CV book actions">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onClick={() => router.push(`/dashboard/job-platform/cv-book?cvBookId=${book.id}`)}
        >
          View CV Book
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => router.push(`/admin/cv-book/screening?cvBookId=${book.id}`)}
        >
          Screen CVs
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setEditingBook(book)}>
          <Pencil className="mr-2 h-4 w-4" />
          Edit details
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {!book.active ? (
          <DropdownMenuItem
            onClick={() => handleToggleActive(book.id, true)}
          >
            <Eye className="mr-2 h-4 w-4" />
            Publish to companies
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            onClick={() => handleToggleActive(book.id, false)}
          >
            <EyeOff className="mr-2 h-4 w-4" />
            Unpublish
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => handleDelete(book.id)}
          className="text-destructive"
        >
          <Trash2 className="mr-2 h-4 w-4" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8">
          <div className="text-center text-muted-foreground">Loading CV Books...</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      {editingBook && (
        <EditCVBookDialog
          cvBook={editingBook}
          open={!!editingBook}
          onOpenChange={(open) => !open && closeEditor()}
          onUpdated={() => {
            loadCVBooks();
            closeEditor();
          }}
        />
      )}
      <Card>
      <CardHeader>
        <CardTitle>All CV Books</CardTitle>
      </CardHeader>
      <CardContent>
        <DataTable
          rows={cvBooks}
          columns={columns}
          getRowId={(book) => String(book.id)}
          noun="CV book"
          search={false}
          defaultSort={{ key: "academicYear", desc: true }}
          containerClassName=""
          emptyMessage="No CV books yet. Create your first CV book to get started"
          onRowClick={setEditingBook}
          isRowSelected={(book) => editingBook?.id === book.id}
          rowActionsAlwaysVisible
          rowActions={rowMenu}
        />
      </CardContent>
    </Card>
    </>
  );
}

function CreateCVBookDialog({ onCreated }: { onCreated?: () => void }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [forms, setForms] = useState<Form[]>([]);
  const [fieldInfo, setFieldInfo] = useState<CVBookFormFields>(NO_FIELDS);
  const [selectedYearId, setSelectedYearId] = useState<string>("");
  const [selectedFormId, setSelectedFormId] = useState<string>("");
  const [studentFirstNameField, setStudentFirstNameField] = useState<string>("");
  const [studentLastNameField, setStudentLastNameField] = useState<string>("");
  const [studentEmailField, setStudentEmailField] = useState<string>("");
  const [studentStudyField, setStudentStudyField] = useState<string>("");
  const [studentCVField, setStudentCVField] = useState<string>("");
  const [backupFieldsEnabled, setBackupFieldsEnabled] = useState(false);
  const [studentFirstNameFieldBackup, setStudentFirstNameFieldBackup] = useState<string>("");
  const [studentLastNameFieldBackup, setStudentLastNameFieldBackup] = useState<string>("");
  const [studentEmailFieldBackup, setStudentEmailFieldBackup] = useState<string>("");
  const [studentStudyFieldBackup, setStudentStudyFieldBackup] = useState<string>("");
  const [studentCVFieldBackup, setStudentCVFieldBackup] = useState<string>("");
  const [studentLinkedinField, setStudentLinkedinField] = useState<string>("");
  const [studentLinkedinFieldBackup, setStudentLinkedinFieldBackup] = useState<string>("");

  useEffect(() => {
    if (open) {
      // Load academic years and forms when dialog opens
      Promise.all([
        fetchAcademicYearsAction(),
        fetchFormsAction(),
      ]).then(([years, formsList]) => {
        setAcademicYears(years);
        setForms(formsList);
      });
    }
  }, [open]);

  // Load form fields when form is selected
  useEffect(() => {
    if (selectedFormId) {
      // Add a small delay to prevent rapid successive calls
      const timeoutId = setTimeout(() => {
        getCVBookMappingFieldsAction(selectedFormId)
          .then((info) => {
            setFieldInfo(info);
            // Reset field selections when form changes
            setStudentFirstNameField("");
            setStudentLastNameField("");
            setStudentEmailField("");
            setStudentStudyField("");
            setStudentCVField("");
            setStudentLinkedinField("");
            setStudentFirstNameFieldBackup("");
            setStudentLastNameFieldBackup("");
            setStudentEmailFieldBackup("");
            setStudentStudyFieldBackup("");
            setStudentCVFieldBackup("");
            setStudentLinkedinFieldBackup("");
          })
          .catch((error) => {
            console.error("[CreateCVBookDialog] Error loading form fields:", error);
            setFieldInfo(NO_FIELDS);
          });
      }, 300); // 300ms debounce
      
      return () => clearTimeout(timeoutId);
    } else {
      setFieldInfo(NO_FIELDS);
    }
  }, [selectedFormId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!selectedYearId || !selectedFormId || !studentFirstNameField || !studentLastNameField || !studentEmailField || !studentStudyField || !studentCVField) {
      toast.error("Please fill in all fields");
      return;
    }

    setLoading(true);
    try {
      const submitData = {
        year: selectedYearId,
        form: selectedFormId,
        student_first_name_field: studentFirstNameField,
        student_last_name_field: studentLastNameField,
        student_email_field: studentEmailField,
        student_study_field: studentStudyField,
        student_cv_field: studentCVField,
        ...(studentLinkedinField && { student_linkedin_field: studentLinkedinField }),
        ...(backupFieldsEnabled && {
          student_first_name_field_backup: studentFirstNameFieldBackup || undefined,
          student_last_name_field_backup: studentLastNameFieldBackup || undefined,
          student_email_field_backup: studentEmailFieldBackup || undefined,
          student_study_field_backup: studentStudyFieldBackup || undefined,
          student_cv_field_backup: studentCVFieldBackup || undefined,
          ...(studentLinkedinFieldBackup && { student_linkedin_field_backup: studentLinkedinFieldBackup }),
        }),
      };
      console.log("[CreateCVBookDialog] Submitting:", submitData);
      const result = await createCVBookAction(submitData);

      if (result.success) {
        setOpen(false);
        // Reset form
        setSelectedYearId("");
        setSelectedFormId("");
        setStudentFirstNameField("");
        setStudentLastNameField("");
        setStudentEmailField("");
        setStudentStudyField("");
        setStudentCVField("");
        setBackupFieldsEnabled(false);
        setStudentFirstNameFieldBackup("");
        setStudentLastNameFieldBackup("");
        setStudentEmailFieldBackup("");
        setStudentStudyFieldBackup("");
        setStudentCVFieldBackup("");
        setStudentLinkedinField("");
        setStudentLinkedinFieldBackup("");
        setFieldInfo(NO_FIELDS);
        // Trigger table reload
        if (onCreated) {
          onCreated();
        }
      } else {
        toast.error(`Failed to create CV Book: ${result.error}`);
      }
    } catch (error) {
      console.error("[CreateCVBookDialog] Error:", error);
      toast.error("Failed to create CV Book");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-2 h-4 w-4" />
          Create CV Book
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create New CV Book</DialogTitle>
          <DialogDescription>
            Create a new CV Book for an academic year. Select a form and map its fields to student data.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="year">Academic Year *</Label>
            <Select value={selectedYearId} onValueChange={setSelectedYearId} required>
              <SelectTrigger id="year" className="w-full">
                {selectedYearId && academicYears.find(y => y.id === selectedYearId) ? (
                  <span className="block truncate">
                    {academicYears.find(y => y.id === selectedYearId)?.name} ({formatDateBE(academicYears.find(y => y.id === selectedYearId)?.start_of_year)} - {formatDateBE(academicYears.find(y => y.id === selectedYearId)?.end_of_year)})
                  </span>
                ) : (
                  <SelectValue placeholder="Select an academic year" />
                )}
              </SelectTrigger>
              <SelectContent>
                {academicYears.map((year) => (
                  <SelectItem key={year.id} value={year.id}>
                    {year.name} ({formatDateBE(year.start_of_year)} - {formatDateBE(year.end_of_year)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="form">Form *</Label>
            <Select value={selectedFormId} onValueChange={setSelectedFormId} required>
              <SelectTrigger id="form" className="w-full">
                {selectedFormId && forms.find(f => f.id === selectedFormId) ? (
                  <span className="block truncate">
                    {forms.find(f => f.id === selectedFormId)?.name}
                  </span>
                ) : (
                  <SelectValue placeholder="Select a form" />
                )}
              </SelectTrigger>
              <SelectContent>
                {forms.map((form) => (
                  <SelectItem key={form.id} value={form.id}>
                    {form.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Field mappings work across all versions of this form. The current version&apos;s
              fields are listed first; fields only older versions have are marked.
            </p>
          </div>

          {fieldInfo.fields.length > 0 && (
            <>
              <FieldSelect
                id="student-first-name-field"
                label="Student First Name Field *"
                value={studentFirstNameField}
                onChange={setStudentFirstNameField}
                info={fieldInfo}
                placeholder="Select field for student first name"
              />

              <FieldSelect
                id="student-last-name-field"
                label="Student Last Name Field *"
                value={studentLastNameField}
                onChange={setStudentLastNameField}
                info={fieldInfo}
                placeholder="Select field for student last name"
              />

              <FieldSelect
                id="student-email-field"
                label="Student Email Field *"
                value={studentEmailField}
                onChange={setStudentEmailField}
                info={fieldInfo}
                placeholder="Select field for student email"
              />

              <FieldSelect
                id="student-study-field"
                label="Student Study Field *"
                value={studentStudyField}
                onChange={setStudentStudyField}
                info={fieldInfo}
                placeholder="Select field for student study/program"
              />

              <FieldSelect
                id="student-cv-field"
                label="Student CV Field *"
                value={studentCVField}
                onChange={setStudentCVField}
                info={fieldInfo}
                placeholder="Select field for student CV/file"
              />

              <FieldSelect
                id="student-linkedin-field"
                label="Student LinkedIn Field (Optional)"
                value={studentLinkedinField}
                onChange={setStudentLinkedinField}
                info={fieldInfo}
                placeholder="Select field for LinkedIn profile URL"
                optional
              />

              <div className="flex items-center space-x-2 pt-4 border-t">
                <Checkbox
                  id="backup-fields"
                  checked={backupFieldsEnabled}
                  onCheckedChange={(checked) => setBackupFieldsEnabled(checked === true)}
                />
                <Label htmlFor="backup-fields" className="text-sm font-medium cursor-pointer">
                  Backup fields on
                </Label>
              </div>

              {backupFieldsEnabled && (
                <>
                  <FieldSelect
                    id="student-first-name-field-backup"
                    label="Student First Name Field Backup (Optional)"
                    value={studentFirstNameFieldBackup}
                    onChange={setStudentFirstNameFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student first name"
                    optional
                  />

                  <FieldSelect
                    id="student-last-name-field-backup"
                    label="Student Last Name Field Backup (Optional)"
                    value={studentLastNameFieldBackup}
                    onChange={setStudentLastNameFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student last name"
                    optional
                  />

                  <FieldSelect
                    id="student-email-field-backup"
                    label="Student Email Field Backup (Optional)"
                    value={studentEmailFieldBackup}
                    onChange={setStudentEmailFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student email"
                    optional
                  />

                  <FieldSelect
                    id="student-study-field-backup"
                    label="Student Study Field Backup (Optional)"
                    value={studentStudyFieldBackup}
                    onChange={setStudentStudyFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student study/program"
                    optional
                  />

                  <FieldSelect
                    id="student-cv-field-backup"
                    label="Student CV Field Backup (Optional)"
                    value={studentCVFieldBackup}
                    onChange={setStudentCVFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student CV/file"
                    optional
                  />

                  <FieldSelect
                    id="student-linkedin-field-backup"
                    label="Student LinkedIn Field Backup (Optional)"
                    value={studentLinkedinFieldBackup}
                    onChange={setStudentLinkedinFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for LinkedIn profile URL"
                    optional
                  />
                </>
              )}
            </>
          )}

          {selectedFormId && fieldInfo.fields.length === 0 && (
            <div className="text-sm text-muted-foreground">
              Loading form fields...
            </div>
          )}

          <MappingWarnings
            info={fieldInfo}
            mapping={{
              cv: { primary: studentCVField, backup: backupFieldsEnabled ? studentCVFieldBackup : "" },
              study: { primary: studentStudyField, backup: backupFieldsEnabled ? studentStudyFieldBackup : "" },
              email: { primary: studentEmailField, backup: backupFieldsEnabled ? studentEmailFieldBackup : "" },
            }}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading || !selectedYearId || !selectedFormId || !studentFirstNameField || !studentLastNameField || !studentEmailField || !studentStudyField || !studentCVField}>
              {loading ? "Creating..." : "Create CV Book"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditCVBookDialog({
  cvBook,
  open,
  onOpenChange,
  onUpdated,
}: {
  cvBook: CVBookRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [fieldInfo, setFieldInfo] = useState<CVBookFormFields>(NO_FIELDS);
  const [studentFirstNameField, setStudentFirstNameField] = useState<string>("");
  const [studentLastNameField, setStudentLastNameField] = useState<string>("");
  const [studentEmailField, setStudentEmailField] = useState<string>("");
  const [studentStudyField, setStudentStudyField] = useState<string>("");
  const [studentCVField, setStudentCVField] = useState<string>("");
  const [studentLinkedinField, setStudentLinkedinField] = useState<string>("");
  const [backupFieldsEnabled, setBackupFieldsEnabled] = useState(false);
  const [studentFirstNameFieldBackup, setStudentFirstNameFieldBackup] = useState<string>("");
  const [studentLastNameFieldBackup, setStudentLastNameFieldBackup] = useState<string>("");
  const [studentEmailFieldBackup, setStudentEmailFieldBackup] = useState<string>("");
  const [studentStudyFieldBackup, setStudentStudyFieldBackup] = useState<string>("");
  const [studentCVFieldBackup, setStudentCVFieldBackup] = useState<string>("");
  const [studentLinkedinFieldBackup, setStudentLinkedinFieldBackup] = useState<string>("");

  const formId = typeof cvBook.form === "object" ? cvBook.form.id : cvBook.form;

  useEffect(() => {
    if (open && formId) {
      getCVBookMappingFieldsAction(formId)
        .then((info) => {
          setFieldInfo(info);
          setStudentFirstNameField(cvBook.student_first_name_field || "");
          setStudentLastNameField(cvBook.student_last_name_field || "");
          setStudentEmailField(cvBook.student_email_field || "");
          setStudentStudyField(cvBook.student_study_field || "");
          setStudentCVField(cvBook.student_cv_field || "");
          setStudentLinkedinField(cvBook.student_linkedin_field || "");
          setBackupFieldsEnabled(!!(
            cvBook.student_first_name_field_backup ||
            cvBook.student_last_name_field_backup ||
            cvBook.student_email_field_backup ||
            cvBook.student_study_field_backup ||
            cvBook.student_cv_field_backup ||
            cvBook.student_linkedin_field_backup
          ));
          setStudentFirstNameFieldBackup(cvBook.student_first_name_field_backup || "");
          setStudentLastNameFieldBackup(cvBook.student_last_name_field_backup || "");
          setStudentEmailFieldBackup(cvBook.student_email_field_backup || "");
          setStudentStudyFieldBackup(cvBook.student_study_field_backup || "");
          setStudentCVFieldBackup(cvBook.student_cv_field_backup || "");
          setStudentLinkedinFieldBackup(cvBook.student_linkedin_field_backup || "");
        })
        .catch((error) => {
          console.error("[EditCVBookDialog] Error loading form fields:", error);
          setFieldInfo(NO_FIELDS);
        });
    }
  }, [open, formId, cvBook]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentFirstNameField || !studentLastNameField || !studentEmailField || !studentStudyField || !studentCVField) {
      toast.error("Please fill in all required fields");
      return;
    }

    setLoading(true);
    try {
      const updateData: Partial<CVBook> = {
        student_first_name_field: studentFirstNameField,
        student_last_name_field: studentLastNameField,
        student_email_field: studentEmailField,
        student_study_field: studentStudyField,
        student_cv_field: studentCVField,
        student_linkedin_field: studentLinkedinField || undefined,
        ...(backupFieldsEnabled && {
          student_first_name_field_backup: studentFirstNameFieldBackup || undefined,
          student_last_name_field_backup: studentLastNameFieldBackup || undefined,
          student_email_field_backup: studentEmailFieldBackup || undefined,
          student_study_field_backup: studentStudyFieldBackup || undefined,
          student_cv_field_backup: studentCVFieldBackup || undefined,
          student_linkedin_field_backup: studentLinkedinFieldBackup || undefined,
        }),
      };
      const result = await updateCVBookAction(cvBook.id, updateData);

      if (result.success) {
        onOpenChange(false);
        onUpdated();
      } else {
        toast.error(`Failed to update CV Book: ${result.error}`);
      }
    } catch (error) {
      console.error("[EditCVBookDialog] Error:", error);
      toast.error("Failed to update CV Book");
    } finally {
      setLoading(false);
    }
  };

  const yearName = typeof cvBook.year === "object" ? cvBook.year?.name : "—";
  const formName = typeof cvBook.form === "object" ? cvBook.form?.name : "—";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit CV Book Details</DialogTitle>
          <DialogDescription>
            Edit field mappings for this CV Book. Year: {yearName}, Form: {formName}.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {fieldInfo.fields.length > 0 && (
            <>
              <FieldSelect
                id="edit-student-first-name-field"
                label="Student First Name Field *"
                value={studentFirstNameField}
                onChange={setStudentFirstNameField}
                info={fieldInfo}
                placeholder="Select field for student first name"
              />

              <FieldSelect
                id="edit-student-last-name-field"
                label="Student Last Name Field *"
                value={studentLastNameField}
                onChange={setStudentLastNameField}
                info={fieldInfo}
                placeholder="Select field for student last name"
              />

              <FieldSelect
                id="edit-student-email-field"
                label="Student Email Field *"
                value={studentEmailField}
                onChange={setStudentEmailField}
                info={fieldInfo}
                placeholder="Select field for student email"
              />

              <FieldSelect
                id="edit-student-study-field"
                label="Student Study Field *"
                value={studentStudyField}
                onChange={setStudentStudyField}
                info={fieldInfo}
                placeholder="Select field for student study/program"
              />

              <FieldSelect
                id="edit-student-cv-field"
                label="Student CV Field *"
                value={studentCVField}
                onChange={setStudentCVField}
                info={fieldInfo}
                placeholder="Select field for student CV/file"
              />

              <FieldSelect
                id="edit-student-linkedin-field"
                label="Student LinkedIn Field (Optional)"
                value={studentLinkedinField}
                onChange={setStudentLinkedinField}
                info={fieldInfo}
                placeholder="Select field for LinkedIn profile URL"
                optional
              />

              <div className="flex items-center space-x-2 pt-4 border-t">
                <Checkbox
                  id="edit-backup-fields"
                  checked={backupFieldsEnabled}
                  onCheckedChange={(checked) => setBackupFieldsEnabled(checked === true)}
                />
                <Label htmlFor="edit-backup-fields" className="text-sm font-medium cursor-pointer">
                  Backup fields on
                </Label>
              </div>

              {backupFieldsEnabled && (
                <>
                  <FieldSelect
                    id="edit-student-first-name-field-backup"
                    label="Student First Name Field Backup (Optional)"
                    value={studentFirstNameFieldBackup}
                    onChange={setStudentFirstNameFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student first name"
                    optional
                  />

                  <FieldSelect
                    id="edit-student-last-name-field-backup"
                    label="Student Last Name Field Backup (Optional)"
                    value={studentLastNameFieldBackup}
                    onChange={setStudentLastNameFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student last name"
                    optional
                  />

                  <FieldSelect
                    id="edit-student-email-field-backup"
                    label="Student Email Field Backup (Optional)"
                    value={studentEmailFieldBackup}
                    onChange={setStudentEmailFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student email"
                    optional
                  />

                  <FieldSelect
                    id="edit-student-study-field-backup"
                    label="Student Study Field Backup (Optional)"
                    value={studentStudyFieldBackup}
                    onChange={setStudentStudyFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student study/program"
                    optional
                  />

                  <FieldSelect
                    id="edit-student-cv-field-backup"
                    label="Student CV Field Backup (Optional)"
                    value={studentCVFieldBackup}
                    onChange={setStudentCVFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for student CV/file"
                    optional
                  />

                  <FieldSelect
                    id="edit-student-linkedin-field-backup"
                    label="Student LinkedIn Field Backup (Optional)"
                    value={studentLinkedinFieldBackup}
                    onChange={setStudentLinkedinFieldBackup}
                    info={fieldInfo}
                    placeholder="Select backup field for LinkedIn profile URL"
                    optional
                  />
                </>
              )}
            </>
          )}

          {formId && fieldInfo.fields.length === 0 && (
            <div className="text-sm text-muted-foreground">
              Loading form fields...
            </div>
          )}

          <MappingWarnings
            info={fieldInfo}
            mapping={{
              cv: { primary: studentCVField, backup: backupFieldsEnabled ? studentCVFieldBackup : "" },
              study: { primary: studentStudyField, backup: backupFieldsEnabled ? studentStudyFieldBackup : "" },
              email: { primary: studentEmailField, backup: backupFieldsEnabled ? studentEmailFieldBackup : "" },
            }}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading || !studentFirstNameField || !studentLastNameField || !studentEmailField || !studentStudyField || !studentCVField}>
              {loading ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

