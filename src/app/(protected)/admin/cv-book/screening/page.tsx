"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { IconFileCv, IconMail } from "@tabler/icons-react";
import { Linkedin } from "lucide-react";
import { CVFirstPagePreview } from "@/components/cv-first-page-preview";
import { CVDocumentViewer } from "@/components/cv-document-viewer";
import { useUser } from "@/providers/UserProvider";
import {
  fetchCVBooksAction,
  fetchCVBookByIdAction,
  fetchCVBookByYearForScreeningAction,
  fetchCVBookStudentDataForScreeningAction,
  approveCVAction,
  rejectCVAction,
  updateStudyOverrideAction,
  toggleCVBookActiveAction,
  fetchStudyOptionsForCVBookAction,
} from "@/app/actions/cv-book";
import type { CVBook, AcademicYear } from "@/lib/schema";
import type { StudentCVData, StudentCVGroup } from "@/lib/repos/cv-book";
import { describeSkipReason, type CVBookSkippedResponses } from "@/lib/cv-book-mapping";
import Link from "next/link";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Check, X, Trash2, Eye, EyeOff, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/admin/PageHeader";

export default function CVBookScreeningPage() {
  const { user } = useUser();
  const searchParams = useSearchParams();
  const cvBookIdParam = searchParams.get("cvBookId");

  const [loading, setLoading] = useState(true);
  const [cvBooks, setCvBooks] = useState<CVBook[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>("");
  const [selectedCVBook, setSelectedCVBook] = useState<CVBook | null>(null);
  const [studentGroups, setStudentGroups] = useState<StudentCVGroup[]>([]);
  const [skipped, setSkipped] = useState<CVBookSkippedResponses | null>(null);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [editingStudy, setEditingStudy] = useState<string | null>(null);
  const [studyInput, setStudyInput] = useState("");
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [studyOptions, setStudyOptions] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<"grid" | "detail">("grid");
  const [selectedStudent, setSelectedStudent] = useState<StudentCVData | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);

  const flatStudents = useMemo(
    () => studentGroups.flatMap((g) => g.students),
    [studentGroups]
  );
  const selectedStudentIndex = useMemo(
    () => (selectedStudent ? flatStudents.findIndex((s) => s.id === selectedStudent.id) : -1),
    [flatStudents, selectedStudent]
  );
  const hasPrevStudent = selectedStudentIndex > 0;
  const hasNextStudent = selectedStudentIndex >= 0 && selectedStudentIndex < flatStudents.length - 1;

  useEffect(() => {
    async function loadBooks() {
      setLoading(true);
      try {
        const books = await fetchCVBooksAction();
        setCvBooks(books);
        if (cvBookIdParam) {
          const linked = await fetchCVBookByIdAction(cvBookIdParam);
          if (linked) {
            const yearId = typeof linked.year === "object" ? linked.year.id : linked.year;
            setSelectedYearId(yearId);
            setSelectedCVBook(linked);
          }
        }
        if (!selectedYearId && books.length > 0) {
          const first = books[0];
          const yearId = typeof first.year === "object" ? first.year.id : first.year;
          setSelectedYearId(yearId);
        }
      } catch (error) {
        console.error("[Screening] Error loading books:", error);
      } finally {
        setLoading(false);
      }
    }
    loadBooks();
  }, [cvBookIdParam]);

  useEffect(() => {
    async function loadCVBookData() {
      if (!selectedYearId) {
        setSelectedCVBook(null);
        setStudentGroups([]);
        setSkipped(null);
        return;
      }
      setLoadingStudents(true);
      try {
        const yearMatch = cvBooks.find((b) => {
          const y = typeof b.year === "object" ? b.year.id : b.year;
          return y === selectedYearId;
        });
        const book = yearMatch ?? (await fetchCVBookByYearForScreeningAction(selectedYearId));
        if (book) {
          setSelectedCVBook(book);
          const [{ groups, skipped }, options] = await Promise.all([
            fetchCVBookStudentDataForScreeningAction(book),
            fetchStudyOptionsForCVBookAction(book),
          ]);
          setStudentGroups(groups);
          setSkipped(skipped);
          setStudyOptions(options);
        } else {
          setSelectedCVBook(null);
          setStudentGroups([]);
          setSkipped(null);
          setStudyOptions([]);
        }
      } catch (error) {
        console.error("[Screening] Error loading CV book:", error);
        setStudentGroups([]);
        setSkipped(null);
        setStudyOptions([]);
      } finally {
        setLoadingStudents(false);
      }
    }
    loadCVBookData();
  }, [selectedYearId, cvBooks]);

  function updateStudentScreeningStatus(studentId: string | number, status: "approved" | "rejected") {
    const id = String(studentId);
    setStudentGroups((prev) =>
      prev.map((g) => ({
        ...g,
        students: g.students.map((s) =>
          String(s.id) === id ? { ...s, screeningStatus: status } : s
        ),
      }))
    );
    setSelectedStudent((prev) =>
      prev && String(prev.id) === id ? { ...prev, screeningStatus: status } : prev
    );
  }

  async function handleApprove(student: StudentCVData) {
    if (!selectedCVBook?.id) return;
    setActionLoading(student.id);
    updateStudentScreeningStatus(student.id, "approved");
    const result = await approveCVAction(selectedCVBook.id, student.id, student.study);
    setActionLoading(null);
    if (!result.success && selectedCVBook) {
      const { groups, skipped } = await fetchCVBookStudentDataForScreeningAction(selectedCVBook);
      setStudentGroups(groups);
      setSkipped(skipped);
    }
  }

  async function handleReject(student: StudentCVData) {
    if (!selectedCVBook?.id) return;
    setActionLoading(student.id);
    updateStudentScreeningStatus(student.id, "rejected");
    const result = await rejectCVAction(selectedCVBook.id, student.id);
    setActionLoading(null);
    if (!result.success && selectedCVBook) {
      const { groups, skipped } = await fetchCVBookStudentDataForScreeningAction(selectedCVBook);
      setStudentGroups(groups);
      setSkipped(skipped);
    }
  }

  async function handleStudySave(student: StudentCVData) {
    if (!selectedCVBook?.id || !studyInput.trim()) return;
    setActionLoading(student.id);
    const result = await updateStudyOverrideAction(selectedCVBook.id, student.id, studyInput.trim());
    setActionLoading(null);
    if (result.success && selectedCVBook) {
      setEditingStudy(null);
      // Refetch to get correct grouping (student may move to different study category)
      const { groups, skipped } = await fetchCVBookStudentDataForScreeningAction(selectedCVBook);
      setStudentGroups(groups);
      setSkipped(skipped);
      const updated = groups.flatMap((g) => g.students).find((s) => String(s.id) === String(student.id));
      if (updated) setSelectedStudent(updated);
    }
  }

  // Publishing is the one switch for companies; it never approves anything.
  // Only CVs approved here are shown, so screening can go on after publishing.
  async function handleTogglePublished() {
    if (!selectedCVBook?.id) return;
    const publish = !selectedCVBook.active;
    setPublishing(true);
    const result = await toggleCVBookActiveAction(selectedCVBook.id, publish);
    setPublishing(false);
    if (result.success) {
      setSelectedCVBook((prev) => (prev ? { ...prev, active: publish } : null));
      setCvBooks((prev) => prev.map((b) => (b.id === selectedCVBook.id ? { ...b, active: publish } : b)));
      setPublishError(null);
    } else {
      setPublishError(result.error ?? `Failed to ${publish ? "publish" : "unpublish"} the CV book`);
    }
  }

  const visibleCount = flatStudents.filter((s) => s.screeningStatus === "approved" && !s.withdrawn).length;
  const unscreenedCount = flatStudents.filter((s) => !s.screeningStatus || s.screeningStatus === "pending").length;

  const availableYears = cvBooks
    .map((b) => (typeof b.year === "object" ? b.year : null))
    .filter((y): y is AcademicYear => y !== null)
    .filter((y, i, self) => self.findIndex((x) => x.id === y.id) === i)
    // Typed as a string, but Prisma hands over a Date: compare as dates.
    .sort((a, b) => new Date(b.start_of_year).getTime() - new Date(a.start_of_year).getTime());

  function formatDate(iso: string | undefined) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleDateString("nl-BE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  }

  // After every hook: returning before them changes the hook order between
  // renders. The admin layout already redirects non-admins; this is a fallback.
  if (!user?.admin) {
    return (
      <div className="container mx-auto sm:p-8">
        <p className="text-destructive">Access denied. Admin only.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <PageHeader title="CV Book Screening" description="Screen CVs before they are shown to companies. Approve, reject, or edit field of study." />

      {loading ? (
        <div className="text-center py-8 text-muted-foreground">Loading CV Books...</div>
      ) : (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-4">
                <Select value={selectedYearId} onValueChange={setSelectedYearId}>
                  <SelectTrigger className="w-[200px]">
                    <SelectValue placeholder="Select year" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableYears.map((y) => (
                      <SelectItem key={y.id} value={y.id}>
                        {y.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedCVBook && (
                  <>
                    <Badge variant={selectedCVBook.active ? "default" : "secondary"}>
                      {selectedCVBook.active ? "Published" : "Hidden from companies"}
                    </Badge>
                    <Button
                      variant={selectedCVBook.active ? "outline" : "default"}
                      onClick={() => {
                        setPublishError(null);
                        setPublishDialogOpen(true);
                      }}
                      disabled={publishing}
                      className="gap-2"
                    >
                      {selectedCVBook.active ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      {selectedCVBook.active ? "Unpublish" : "Publish"}
                    </Button>
                    <AlertDialog open={publishDialogOpen} onOpenChange={setPublishDialogOpen}>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            {selectedCVBook.active ? "Unpublish this CV book?" : "Publish this CV book?"}
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            {selectedCVBook.active ? (
                              <>Companies will no longer see this book. Screening is kept, so you can publish it again later.</>
                            ) : (
                              <>
                                Companies that bought this year will see the {visibleCount} approved{" "}
                                {visibleCount === 1 ? "CV" : "CVs"}.
                                {unscreenedCount > 0 && (
                                  <>
                                    {" "}{unscreenedCount} not yet screened {unscreenedCount === 1 ? "stays" : "stay"} hidden
                                    until you approve {unscreenedCount === 1 ? "it" : "them"}.
                                  </>
                                )}{" "}
                                Rejected CVs and students who opted out are never shown.
                              </>
                            )}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={async () => {
                              setPublishDialogOpen(false);
                              await handleTogglePublished();
                            }}
                          >
                            {selectedCVBook.active ? "Unpublish" : "Publish"}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                    {publishError && <span className="text-sm text-destructive">{publishError}</span>}
                  </>
                )}
              </div>
            </CardHeader>
          </Card>

          {/* Responses the book's field mapping finds nothing in would
              otherwise just be missing. Field names and counts only, never
              values: those are student data. */}
          {!loadingStudents && selectedCVBook && skipped && skipped.reasons.length > 0 && (
            <div
              role="alert"
              className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <div className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  {skipped.reasons.map((r) => (
                    <p key={r.reason}>
                      {r.count} {r.count === 1 ? "response" : "responses"} could not be shown: {describeSkipReason(r)}.
                    </p>
                  ))}
                  <p>
                    This usually means the book maps a field the current form no longer has.{" "}
                    <Link href={`/admin/cv-book?edit=${selectedCVBook.id}`} className="font-medium underline underline-offset-2">
                      Edit this book&apos;s field mapping
                    </Link>
                  </p>
                </div>
              </div>
            </div>
          )}

          {loadingStudents ? (
            <div className="text-center py-8 text-muted-foreground">Loading CVs...</div>
          ) : viewMode === "detail" && selectedStudent ? (
            <div className="flex flex-col min-h-0" style={{ minHeight: "calc(100vh - 12rem)" }}>
              <div className="flex items-center justify-between gap-2 shrink-0 mb-4">
                <Button
                  variant="outline"
                  onClick={() => {
                    setViewMode("grid");
                    setSelectedStudent(null);
                    setEditingStudy(null);
                  }}
                >
                  ← Back<span className="hidden sm:inline"> to Overview</span>
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    disabled={!hasPrevStudent}
                    onClick={() => {
                      if (!hasPrevStudent) return;
                      const prev = flatStudents[selectedStudentIndex - 1];
                      if (prev) {
                        setSelectedStudent(prev);
                        setEditingStudy(null);
                      }
                    }}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!hasNextStudent}
                    onClick={() => {
                      if (!hasNextStudent) return;
                      const next = flatStudents[selectedStudentIndex + 1];
                      if (next) {
                        setSelectedStudent(next);
                        setEditingStudy(null);
                      }
                    }}
                  >
                    Next
                  </Button>
                </div>
              </div>
              <Card
                className={`flex flex-col flex-1 min-h-0 ${
                  selectedStudent?.screeningStatus === "rejected"
                    ? "border-destructive/50 bg-destructive/5"
                    : ""
                }`}
              >
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <CardTitle className="text-2xl mb-2">
                        {selectedStudent.firstName} {selectedStudent.lastName}
                      </CardTitle>
                      <div className="flex items-center gap-4 flex-wrap">
                        {selectedStudent.email && (
                          <div className="flex items-center gap-2">
                            <IconMail className="h-5 w-5 text-muted-foreground" />
                            <a href={`mailto:${selectedStudent.email}`} className="break-all text-vtk-blue hover:underline">
                              {selectedStudent.email}
                            </a>
                          </div>
                        )}
                        {selectedStudent.linkedinUrl && (
                          <a
                            href={selectedStudent.linkedinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 text-vtk-blue hover:underline"
                          >
                            <Linkedin className="h-5 w-5" />
                            LinkedIn
                          </a>
                        )}
                        <Badge variant="secondary" className="max-w-full whitespace-normal text-left">{selectedStudent.study}</Badge>
                        <span className="text-xs text-muted-foreground">
                          Uploaded: {formatDate(selectedStudent.submittedAt)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {selectedStudent?.screeningStatus === "approved" ? (
                        <Badge variant="default" className="gap-1">
                          <Check className="h-3 w-3" /> Approved
                        </Badge>
                      ) : selectedStudent?.screeningStatus === "rejected" ? (
                        <Badge variant="destructive" className="gap-1">
                          <X className="h-3 w-3" /> Rejected
                        </Badge>
                      ) : null}
                      {selectedStudent?.withdrawn && <WithdrawnBadge />}
                      {selectedStudent?.screeningStatus !== "rejected" && (
                        <Button
                          size="sm"
                          variant={selectedStudent?.screeningStatus === "approved" ? "outline" : "default"}
                          onClick={() => handleApprove(selectedStudent)}
                          disabled={actionLoading === selectedStudent.id}
                          className="gap-1"
                        >
                          <Check className="h-4 w-4" /> Approve
                        </Button>
                      )}
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={actionLoading === selectedStudent.id}
                            className="gap-1"
                          >
                            <Trash2 className="h-4 w-4" /> Remove
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Remove from CV Book?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Remove &quot;{selectedStudent.firstName} {selectedStudent.lastName}&quot; from the CV Book? They will not be shown to companies.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleReject(selectedStudent)}
                              className="bg-destructive hover:bg-destructive/90"
                            >
                              Remove
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    {editingStudy === selectedStudent.id ? (
                      <>
                        {studyOptions.length > 0 ? (
                          <Select value={studyInput} onValueChange={setStudyInput}>
                            <SelectTrigger className="max-w-[220px]">
                              <SelectValue placeholder="Select field of study" />
                            </SelectTrigger>
                            <SelectContent>
                              {[
                                ...(studyInput && !studyOptions.includes(studyInput) ? [studyInput] : []),
                                ...studyOptions,
                              ].map((opt) => (
                                <SelectItem key={opt} value={opt}>
                                  {opt}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            value={studyInput}
                            onChange={(e) => setStudyInput(e.target.value)}
                            placeholder="Field of study"
                            className="max-w-[200px]"
                          />
                        )}
                        <Button
                          size="sm"
                          onClick={() => handleStudySave(selectedStudent)}
                          disabled={actionLoading === selectedStudent.id}
                        >
                          Save
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingStudy(null)}>
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <>
                        <span className="text-sm">
                          Study: <strong>{selectedStudent.study}</strong>
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingStudy(selectedStudent.id);
                            setStudyInput(selectedStudent.study);
                          }}
                        >
                          Edit
                        </Button>
                      </>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="flex-1 min-h-0 flex flex-col">
                  {selectedStudent.cvFileUrl && (
                    <div className="mt-4 flex-1 min-h-0 flex flex-col">
                      <CVDocumentViewer
                        fileUrl={selectedStudent.cvFileUrl}
                        title={`CV for ${selectedStudent.firstName} ${selectedStudent.lastName}`}
                        className="flex-1 min-h-[70vh]"
                      />
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : flatStudents.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                {selectedYearId ? "No CVs to screen for this year." : "Select an academic year."}
              </CardContent>
            </Card>
          ) : (
            <Accordion type="multiple" className="w-full space-y-3">
              {studentGroups.map((group) => (
                <AccordionItem
                  key={group.study}
                  value={group.study}
                  className="border rounded-xl bg-white/80 shadow-sm ring-1 ring-black/5 px-2 hover:bg-white transition-colors"
                >
                  <AccordionTrigger className="px-3 cursor-pointer hover:no-underline">
                    <div className="flex items-center justify-between gap-3 w-full pr-2">
                      <span className="min-w-0 text-base sm:text-lg font-semibold text-neutral-900">{group.study}</span>
                      <span className="shrink-0 whitespace-nowrap text-sm text-muted-foreground">
                        {group.students.length} CV{group.students.length !== 1 ? "s" : ""}
                      </span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="px-3 pb-4">
                    <div className="space-y-4 pt-4">
                      {group.students.map((student) => {
                        const status = student.screeningStatus ?? "pending";
                        const isApproved = status === "approved";
                        const isRejected = status === "rejected";
                        const isLoading = actionLoading === student.id;

                        return (
                          <div
                            key={student.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setSelectedStudent(student);
                              setViewMode("detail");
                              setEditingStudy(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedStudent(student);
                                setViewMode("detail");
                                setEditingStudy(null);
                              }
                            }}
                            className={`flex flex-col sm:flex-row gap-4 p-4 rounded-lg border cursor-pointer transition-colors ${
                              isRejected ? "bg-destructive/10 border-destructive/30 hover:bg-destructive/15" : "hover:bg-muted/50"
                            }`}
                          >
                            <div className="flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-medium">
                                  {student.firstName} {student.lastName}
                                </span>
                                {isApproved && (
                                  <Badge variant="default" className="gap-1">
                                    <Check className="h-3 w-3" /> Approved
                                  </Badge>
                                )}
                                {isRejected && (
                                  <Badge variant="destructive" className="gap-1">
                                    <X className="h-3 w-3" /> Rejected
                                  </Badge>
                                )}
                                {student.withdrawn && <WithdrawnBadge />}
                              </div>
                              <p className="text-sm text-muted-foreground">{student.email}</p>
                              <p className="text-xs text-muted-foreground mt-1">
                                Uploaded: {formatDate(student.submittedAt)}
                              </p>
                              <div className="mt-2 flex items-center gap-2">
                                {editingStudy === student.id ? (
                                  <>
                                    {studyOptions.length > 0 ? (
                                      <Select
                                        value={studyInput}
                                        onValueChange={setStudyInput}
                                      >
                                        <SelectTrigger className="max-w-[220px]">
                                          <SelectValue placeholder="Select field of study" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {[
                                            ...(studyInput && !studyOptions.includes(studyInput) ? [studyInput] : []),
                                            ...studyOptions,
                                          ].map((opt) => (
                                            <SelectItem key={opt} value={opt}>
                                              {opt}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    ) : (
                                      <Input
                                        value={studyInput}
                                        onChange={(e) => setStudyInput(e.target.value)}
                                        placeholder="Field of study"
                                        className="max-w-[200px]"
                                      />
                                    )}
                                    <Button size="sm" onClick={() => handleStudySave(student)} disabled={isLoading}>
                                      Save
                                    </Button>
                                    <Button size="sm" variant="ghost" onClick={() => setEditingStudy(null)}>
                                      Cancel
                                    </Button>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-sm">
                                      Study: <strong>{student.study}</strong>
                                    </span>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setEditingStudy(student.id);
                                        setStudyInput(student.study);
                                      }}
                                    >
                                      Edit
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="w-32 h-40 rounded border overflow-hidden bg-muted flex-shrink-0">
                                {student.cvFileUrl ? (
                                  <CVFirstPagePreview
                                    fileUrl={student.cvFileUrl}
                                    fileId={student.cvFileId}
                                    className="w-full h-full min-h-0"
                                    title={`CV ${student.firstName} ${student.lastName}`}
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <IconFileCv className="h-10 w-10 text-muted-foreground" />
                                  </div>
                                )}
                              </div>
                              <div className="flex flex-col gap-1">
                                {!isRejected && (
                                  <Button
                                    size="sm"
                                    variant={isApproved ? "outline" : "default"}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleApprove(student);
                                    }}
                                    disabled={isLoading}
                                    className="gap-1"
                                  >
                                    <Check className="h-4 w-4" /> Approve
                                  </Button>
                                )}
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button
                                      size="sm"
                                      variant="destructive"
                                      disabled={isLoading}
                                      className="gap-1"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Trash2 className="h-4 w-4" /> Remove
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent onClick={(e) => e.stopPropagation()}>
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>Remove from CV Book?</AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Remove &quot;{student.firstName} {student.lastName}&quot; from the CV Book? They will not be shown to companies.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                                      <AlertDialogAction
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleReject(student);
                                        }}
                                        className="bg-destructive hover:bg-destructive/90"
                                      >
                                        Remove
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          )}
        </>
      )}
    </div>
  );
}

/** The student opted out on /student/account: companies never see them, whatever the screening says. */
function WithdrawnBadge() {
  return (
    <Badge variant="outline" title="The student asked not to be shown in CV books. Companies do not see this CV.">
      Withdrawn by student
    </Badge>
  );
}
