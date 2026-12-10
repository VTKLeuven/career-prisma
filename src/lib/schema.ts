// lib/schema.ts
export type AppRole = { id: string; name: string };

export type AppUser = {
  id: string;
  name: string | null;
  title?: string;
  email: string;
  tel?: string | null;
  role?: string | AppRole | null;
  admin: boolean;
  company?: Company | null;
  status?: string;
  is_shifter?: boolean;
} | null;

export type UserSummary = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  title: string | null;
  avatar: string | null;
  /** Optional target for the homepage team card. See users.profile_link. */
  profile_link?: string | null;
};

export type CompanyRep = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  title?: string;
  email: string;
  tel?: string | null;
  role?: string | AppRole | null;
  admin: boolean;
  company: Company;
  status: string;
  avatar?: string;
};

export type AttendantScan = {
  id: string;
  attendant_uuid: string;
  form_response_id: string | FormResponse;
  company_id?: string | Company; // optional because your API sometimes omits it
  scanned_by: string | CompanyRep | AppUser;
  scanned_at: string;

  liked?: boolean;
  comment?: string | null;
  feedback_updated_at?: string | null;
};

export type Student = {
  id: string;
  username: string; // LITUS-era: the r-number. SSO-created: the r-number, else the email
  first_name: string | null;
  last_name: string | null;
  full_name?: string; // Full name from the VTK SSO
  email: string;
  university_status?: string; // "student"
  university?: string; // University name (e.g., "KU Leuven", "Universiteit Gent")
  organization_status?: string; // e.g., "praesidium" (kept for backward compatibility)
  in_workinggroup?: boolean;
  sso_subject?: string; // OIDC `sub` at the VTK SSO; absent for password accounts
  study_programmes: string[]; // Lowercased SSO enum values, e.g. ["computer_science"]
  study_years: string[]; // Lowercased SSO enum values, e.g. ["master_1"]
  study_confirmed_year?: number; // Academic year the study info was confirmed for
  not_at_faculty?: boolean; // True when the member does not study at FIRW
  student_number?: string; // r-number, e.g. "r0812345"
  sso_synced_at?: string; // ISO date of the last claim refresh
  study_self_reported: boolean; // Programmes chosen on Career, not taken from the SSO
  study_master_ids: string[]; // Masters ticked on Career (src/lib/study-choices.ts)
  study_faculty_ids: string[]; // Faculties without masters ticked on Career
  sso_study_programmes: string[]; // What the SSO last sent, verbatim (may be [])
  sso_study_years: string[]; // What the SSO last sent, verbatim (may be [])
  sso_locale?: string; // The SSO's `locale` claim as sent, e.g. "nl-BE"
  preferred_language?: string; // "nl" | "en", chosen on /student/account
  cv_book_opt_out: boolean; // Hidden from companies in every CV book, by their own choice
  // The password hash, SSO access token and verification token never leave
  // the database layer (see SECRET_COLUMNS in lib/prisma.ts). Code that has
  // to check a password loads the hash on its own (getStudentPasswordHash).
  has_password?: boolean; // Set by getStudentFromCookies: a password account
  verified?: boolean; // Whether email has been verified
  date_created?: string;
  date_updated?: string;
  is_shifter?: boolean;
};

export type Company = {
  id: string;
  name: string;
  /** Grant types held this academic year (lib/grants.ts), set by shapeCompany(). */
  grants?: string[];
  salesperson?: { id: string; first_name: string | null; last_name: string | null } | string | null;
  logo?: string;
  page_image?: string;
  website?: string;
  short_description?: string;
  long_description?: string;
  location?: string;
  VAT?: string | null;
  address_street?: string | null;
  address_number?: string | null;
  address_zip?: string | null;
  address_city?: string | null;
  address_country?: string | null;
  address: string;
  status?: string;
  representatives?: CompanyRep[];
  /** The rep automated company mail goes to; null mails every active or invited rep (BR-66). */
  primary_contact_id?: string | null;
  category?: Master[] | { master_id: string }[];
  options?: CareerEventOption[];
  option_history?: Array<{
    id: string;
    academic_year: AcademicYear | null;
    price_at_sale: number | null;
    name_at_sale: string | null;
    status: string;
    date_created?: string | null;
    option: CareerEventOption;
  }>;
  sub_option_history?: Array<{
    id: string;
    academic_year: AcademicYear | null;
    price_at_sale: string | null;
    name_at_sale: string | null;
    status: string;
    date_created?: string | null;
    sub_option: CareerSubOption;
  }>;
};

/**
 * A company as a public logo card -- the event page's "Explore companies"
 * grid. Only what the grid and its detail view render, plus the status and
 * grants hasCompanyPageAccess() reads; a full Company fits it too.
 */
export type CompanyCard = {
  id: string;
  name: string | null;
  status?: string;
  logo?: string | null;
  short_description?: string | null;
  grants?: string[];
};

export type CareerEvent = {
  id: string;
  name: string;
  description: string;
  image: string;
  shout: string;
  location: string;
  date: string;
  start_hour: string;
  end_hour: string;
  max_companies: number;
  num_of_companies?: number;
  num_of_students: number;
  status?: string;
  academic_year_id?: string | number;
  academic_year?: AcademicYear | null;
  series_key?: string;
  options: CareerEventOption[];
  href?: string;
}

export type CareerSubOption = {
  id: string;
  name: string;
  description: string;
  price: string;
  /** What buying it gives (lib/grants.ts); loaded where the admin form or access checks need it. */
  grants?: { type: string; config: unknown }[];
}

export type CareerEventOption = {
  id: string;
  name: string;
  description: string;
  price: string;
  events?: CareerEvent[];
  event?: CareerEvent; // Deprecated: use events instead (kept for backward compatibility)
  sub_options?: CareerSubOption[];
  academic_year_id?: string | number;
  academic_year?: AcademicYear | null;
  series_key?: string;
}

/** Header button types that can be shown on the event page header */
// "companies" is not a header button: it shows the "Explore companies" button in
// the event hero, and is the switch that makes the attending-companies list
// public at all. It lives in header_buttons so it reuses the same admin toggle.
export type HeaderButtonType = 'floorplan' | 'company_guide' | 'cv_upload' | 'matching_software' | 'companies';

/** Schedule for an event - PDF per master (student timetables). Companies holding the student-schedules grant (lib/grants.ts) see schedules for masters in their company.category. */
export type Schedule = {
  id: string;
  event: string | CareerEvent;
  master: string | Master;
  pdf: string | { id?: string }; // Directus file
};

/** RIASEC types for student matching (Holland codes) */
export type RIASECType = 'R' | 'I' | 'A' | 'S' | 'E' | 'C';

/** Config for a master-degrees form field used as company category source (interested study fields) */
export type MatchingCategoryFormField = {
  formId: string;
  formVersionId: string;
  fieldName: string;
};

/** Matching software config - per year and event, with optional prerequisite form */
export type MatchingSoftware = {
  id: string;
  year: string | AcademicYear;
  event: string | CareerEvent;
  prerequisite_form?: string | Form;
  /** When set, company "interested categories" come from these form fields instead of company.category. Add JSON field "category_form_fields" to Matching_Software in Directus. */
  category_form_fields?: MatchingCategoryFormField[];
  active: boolean;
  /** When true, companies can view their matched students. Add boolean field "companies_can_view_matches" to Matching_Software in Directus. */
  companies_can_view_matches?: boolean;
};

/** Student's RIASEC matching response - one per student per matching software */
export type StudentMatchingResponse = {
  id: string;
  student: string | Student;
  matching_software: string | MatchingSoftware;
  riasec_answers: Record<string, string>; // { "1": "A", "2": "B", ... }
  riasec: Record<RIASECType, number>; // percentages
  prerequisite_form_response?: Record<string, unknown>; // included form response data
  general_info_answers?: { work_preference: string[]; company_preference?: string[]; options_preference?: string[] }; // General info multiselect
  companies?: string[] | Array<{ id: string; name?: string }>; // M2M – matched company IDs or expanded objects
};

/** OCIA culture types for company matching (Clan, Adhocracy, Market, Hierarchy) */
export type OCIAType = "Clan" | "Adhocracy" | "Market" | "Hierarchy";

/** Company's OCIA matching response - one per company per matching software */
export type CompanyMatchingResponse = {
  id: string;
  company: string | Company;
  matching_software: string | MatchingSoftware;
  ocia_answers: Record<string, string>; // { "1": "A", "2": "B", ... }
  ocia: Record<OCIAType, number>; // percentages
  general_info_answers?: { work_preference: string[]; company_type?: string[]; work_options?: string[] }; // General info multiselect
  students?: string[] | Array<{ id: string; first_name: string | null; last_name: string | null; email: string }>; // M2M – students who matched with this company
};

export type CareerEventPage = {
  id: string;
  /** No status of its own: the page is live when `event.status` is published. */
  event: CareerEvent;
  description_EN: string;
  image: string;
  registration_link?: string;
  tagline?: string;
  timetable?: TimeSlot[];
  address?: string;
  parking?: string;
  location?: {
    type: "Point";
    coordinates: [number, number]; // [lng, lat]
  };
  companies?: Company[];
  floorplan?: Floorplan;
  company_guide?: string; // Directus file ID for PDF
  /** Which buttons to show in the event header. When empty/undefined, falls back to legacy behavior (header based on floorplan). Add a JSON field "header_buttons" to career_event_page in Directus (array of strings: "floorplan", "company_guide"). */
  header_buttons?: HeaderButtonType[];
  /** Optional speakers (M2M with speaker collection). Each speaker has representative (M2O directus_users) and time (M2O timetable). */
  speakers?: Speaker[];
};

/** Config for a master-degrees form field used as floorplan category source */
export type FloorplanCategoryFormField = {
  formId: string;
  formVersionId: string;
  fieldName: string;
};

/** Config for a form field used as company display name on the floorplan */
export type FloorplanCompanyNameFormField = {
  formId: string;
  formVersionId: string;
  fieldName: string;
};

/** Timetable type - optional JSON array on timetable slots. When present, enables type filter (student/company/discovery). */
export type TimetableType = 'student' | 'company' | 'discovery';

export type TimeSlot = {
  id: string;
  title: string;
  events?: CareerEventPage[];
  description?: string;
  start_time: string;
  end_time: string;
  icon?: string;
  /** Optional: array of types e.g. ["student"]. When any slot has this, show type filter above timetable. */
  type?: TimetableType[];
  /** Optional: M2O speaker. When present, slot is clickable to speaker page. */
  speaker?: Speaker | null;
}

/** Speaker for a career event - representative (M2O directus_users) + time (M2O timetable) */
export type Speaker = {
  id: string;
  /** Personal info (HTML) - bio, title, etc. */
  personal_information?: string | null;
  /** Talk content / abstract (HTML) */
  content?: string | null;
  representative?: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    avatar?: string | { id?: string } | null;
    company?: { id: string; name: string; logo?: string | { id?: string } | null; status?: string; options?: unknown[] } | null;
  } | null;
  time?: {
    id: string;
    title?: string | null;
    start_time: string;
    end_time?: string;
  } | null;
};

export type Floorplan = {
  id: string;
  name: string;
  svg_file: string;
  year: string;
  background_image?: string;
  /** Master-degrees form fields to use for floorplan category filter. When set, replaces standard master categories with a select of masters from these form fields. Add a JSON field "floorplan_category_form_fields" to Floorplan in Directus. */
  floorplan_category_form_fields?: FloorplanCategoryFormField[];
  /** Form fields to use as company display name on the floorplan (tooltip, popup). Tried in order; first non-empty value wins. Add a JSON field "floorplan_company_name_form_field" to Floorplan in Directus. */
  floorplan_company_name_form_field?: FloorplanCompanyNameFormField[];
}

export type Booth = {
  id: string;
  booth_number: number;
  coords: { x_pct: number; y_pct: number; width_pct: number; height_pct: number };
  Floorplan: Floorplan;
  company?: Company;
  zone?: Zone | string;
}

export type Master = {
  id: string;
  name: string;
  short_name: string;
  logo: string;
  students?: number;
  modules?: string; // HTML content
  /** HTML explaining the study direction; shown behind the info button on master-degrees fields and /our-students */
  description?: string | null;
  /** vtk.be study programme (SSO enum value) this master matches; prefills master-degree fields for students */
  study_programme?: string | null;
}

/** Faculty with optional masters relation (from Directus faculty collection) */
export type Faculty = {
  id: string;
  name: string;
  logo?: string;
  masters?: Array<{ master_id: Master | null } | Master>;
}

export type Form = {
  id: string;
  /** Internal name, for the admin back office. */
  name: string;
  /** Company-facing name; null/empty falls back to `name` (formDisplayName()). */
  display_name?: string | null;
  slug: string;
  description?: string;
  is_active?: boolean;
  /** Groups the form on the admin forms list; null means "No folder". */
  folder?: string | null;
  /**
   * Automatic reminders to companies that have not filled the form in (BR-65).
   * Raw JSON from the database: read it through parseReminderSettings() in
   * lib/form-reminders.ts, never directly.
   */
  reminder_settings?: unknown;
  // Nullable in the database: forms from the Directus era can lack either.
  created_at: string | null;
  updated_at: string | null;
  form_versions?: FormVersion[];  // Changed from 'versions' to 'form_versions'
};

/**
 * `forms.reminder_settings` (BR-65): every `interval_weeks`, the companies of
 * the form's event that still have not filled it in are mailed `subject` /
 * `content`, with the `{tags}` of renderReminderTemplate() filled in. Stored
 * per form rather than in a version's metadata so it survives a new version.
 */
export type FormReminderSettings = {
  enabled: boolean;
  /** Whole weeks between two reminders to the same company; at least 1. */
  interval_weeks: number;
  subject: string;
  content: string;
};

export type FormMetadata = {
  deadline?: string; // ISO date string
  max_entries?: number; // Maximum number of submissions allowed
  is_event_registration?: boolean; // If true, this form is for event registration (student forms)
  is_company_form?: boolean; // If true, this form is for companies
  event_id?: string; // ID of the linked career event (for event registration forms and company forms)
  option_ids?: string[]; // IDs of career event options - companies with these options are assigned to this form
  event_email_subject?: string; // Email subject for event confirmation
  event_email_content?: string; // Email content for event confirmation
  event_date?: string; // Event start date/time (ISO string)
  event_end_date?: string; // Event end date/time (ISO string)
  event_location?: string; // Event location
  company_form_email_subject?: string; // Email subject for company form confirmation
  company_form_email_content?: string; // Email content for company form confirmation
  send_company_form_email?: boolean; // Whether to send confirmation email for company forms
  requires_login?: boolean; // If true, only logged-in students can submit this form
  is_compulsory?: boolean; // If true, companies must fill in this version or newer; earlier versions do not count
  /** Column mappings for the scanning system. Used to show University, Faculty, Master, Year of study in scan views. */
  scanning_columns?: {
    university?: string; // Form field name for university
    faculty?: string; // Form field name for faculty
    master?: string; // Form field name for master degree
    year_of_study?: string; // Form field name for year of study
    first_name?: string; // Form field name for the first name (else guessed, see getAttendeeName)
    last_name?: string; // Form field name for the last name
    full_name?: string; // Form field name for the full name
    email?: string; // Form field name for the e-mail (else `email`, else the account e-mail)
  };
  [key: string]: unknown; // Allow other metadata fields
};

export type FormVersion = {
  id: string;
  form_id: string | Form;
  version_number: number;
  schema: FormSchema;
  is_active: boolean;
  created_at: string;
  metadata?: FormMetadata;
}

export type FormSchema = {
  fields: FormField[];
}

export type FormField = {
  id: string;
  name: string;
  label: string;
  /** `information` is not a question: it shows `description` (rich text) and collects no answer. */
  type: 'text' | 'textarea' | 'email' | 'number' | 'select' | 'checkbox' | 'radio' | 'file' | 'date' | 'date-range' | 'time' | 'linkedin' | 'master-degrees' | 'study-programme' | 'study-year' | 'information';
  required?: boolean;
  placeholder?: string;
  options?: string[]; // for select, radio, checkbox
  validation?: {
    min?: number;
    max?: number;
    pattern?: string;
    maxFileSize?: number; // Max file size in bytes (for file fields)
    allowedFileTypes?: string[]; // Allowed extensions (".pdf") or MIME types ("image/*") for file fields
    wordLimit?: number; // Maximum number of words (for textarea fields)
  };
  layout?: 'full' | 'half' | 'third' | 'two-thirds'; // Field width layout
  multiple?: boolean; // For file fields - allow multiple file uploads; for study-programme/study-year - checkboxes instead of a single select
  image?: string; // Directus file ID for field image (useful for material-related forms)
  description?: string; // Description text to show with the field; HTML from the rich-text editor for `information` fields
  /** For master-degrees: allow selecting multiple masters (checkbox mode) */
  masterDegreesMultiple?: boolean;
  /** For master-degrees: show options grouped by faculty (fac. {faculty} - {master}) */
  masterDegreesIncludeFaculties?: boolean;
}

export type FormResponse = {
  id: string;
  form_version_id: string | FormVersion;
  user_id?: string | AppUser;
  student_id?: string | Student; // Student who submitted the form (for student forms)
  data: Record<string, unknown>;
  submitted_at: string;
  /** When true, this response is archived (superseded by a newer submission from the same student). Hidden from lists and counts. */
  archived?: boolean;
  attachments?: string[]; // Directus file IDs
  attendant_uuid?: string; // Unique UUID for event registration attendants
  company_id?: string | Company; // Company that submitted the form (for company forms)
  submitter_first_name?: string; // First name of person who submitted (for company forms, especially non-logged-in)
  submitter_last_name?: string; // Last name of person who submitted (for company forms, especially non-logged-in)
  submitter_email?: string; // Email of person who submitted (for company forms, especially non-logged-in)
}

export type AcademicYear = {
  id: string;
  name: string;
  start_of_year: string;
  end_of_year: string;
}

export type CVBook = {
  id: string;
  year: string | AcademicYear;
  form: string | Form;
  student_first_name_field: string;
  student_last_name_field: string;
  student_email_field: string;
  student_study_field: string;
  student_cv_field: string;
  student_linkedin_field?: string;
  student_first_name_field_backup?: string;
  student_last_name_field_backup?: string;
  student_email_field_backup?: string;
  student_study_field_backup?: string;
  student_cv_field_backup?: string;
  student_linkedin_field_backup?: string;
  active: boolean;
  /** When true, companies can see approved CVs. Admin screens first, then sets this. */
}

/** Company favourite for a student CV in a CV Book. */
export type CVBookFavourite = {
  id: string;
  company: string | { id: string };
  form_response: string | FormResponse;
  cv_book: string | CVBook;
  date_created?: string;
}

export type Drink = {
  id: string;
  name: string;
  type: 'drink' | 'snack';
  visible_from?: string; // Time string "HH:mm" or ISO
  visible_until?: string;
  is_active: boolean;
  image?: string; // Directus file ID
  icon?: string; // Iconify string
}

export type Zone = {
  id: string;
  name: string;
  booths: string[] | Booth[]; // M2M
  dot_color?: string | null; // Hex color for shifter dashboard zone indicator (e.g. #ff0000)
}

export type Order = {
  id: string;
  booth: string | Booth;
  company: string | Company; // Denormalized for easier querying? Or computed. Directus usually links relations.
  items: OrderItem[]; // JSON field
  status: 'pending' | 'preparing' | 'finished';
  shifter?: string | AppUser;
  shifter_name?: string; // Display name of the shifter (works for both Directus users and student shifters)
  date_created: string;
  date_updated: string;
  zone?: string | Zone; // Snapshot of zone at time of order? or relational.
}

export type OrderItem = {
  drink_id: string;
  name: string;
  quantity: number;
}

export type CompanyUserRequest = {
  id: string;
  email: string;
  role?: string | AppRole; // ID or Role object
  status: string;
  date_created: string;
  company?: string | Company;
  salesperson?: string | AppUser;
  first_name?: string | null;
  last_name?: string | null;
  tel?: string | null;
  title?: string | null;
  invite_token_hash?: string;
  invite_token_created?: string;
}

export type EventCheckin = {
  id: string;
  barcode: string;
  event_id: string;
  checked_in_at: string;
  date_created?: string;
};

/** Signage screen — each represents a physical display (Raspberry Pi) */
export type SignageScreen = {
  id: string;
  name: string;
  slug: string; // URL slug for public access: /screen/{slug}
  status: 'published' | 'draft';
};

/** Signage media — uploaded PDF, MP4 or image for display on screens */
export type SignageMedia = {
  id: string;
  name: string;
  type: 'pdf' | 'video' | 'image';
  file: string | { id?: string }; // Directus file reference
};

/** Signage schedule slot — maps media to a screen for a time range (Brussels TZ, 24h) */
export type SignageScheduleSlot = {
  id: string;
  screen: string | SignageScreen; // M2O
  /** Directus field is "file" (M2O to signage_media) */
  file: string | SignageMedia | null;
  start_time: string; // "HH:mm" (24h, Europe/Brussels)
  end_time: string;   // "HH:mm" (24h, Europe/Brussels)
};

export type VacancyType = {
  id: string;
  name: string;
  sort?: number;
  active: boolean;
};

export type VacancySector = {
  id: string;
  name: string;
  sort?: number;
  active: boolean;
};

export type VacancySectionConfig = {
  id: string;
  /** Optional legacy slug; vacancy.sections is keyed by config `id`. */
  key?: string;
  label: string;
  sort?: number;
  active: boolean;
  required: boolean;
};

export type Vacancy = {
  id: string;
  status: 'draft' | 'published' | 'archived';
  date_created: string;
  date_updated?: string;
  company: string | Company;
  title: string;
  type: string | VacancyType;
  /** Legacy single sector (M2O). Kept in sync as first selected sector when using M2M. */
  sector?: string | VacancySector;
  /**
   * M2M sectors (junction rows from API), or client writes: array of `vacancy_sectors` ids.
   * Junction FK is usually `sector_id` → vacancy_sectors; some setups use `vacancy_sectors_id`.
   */
  sectors?: Array<
    | string
    | {
        sector_id?: string | VacancySector;
        vacancy_sectors_id?: string | VacancySector;
      }
  >;
  location: string;
  contact_email: string;
  contact_name?: string;
  contact_phone?: string;
  sections: Record<string, string>;
  masters?: Array<{ master_id: Master | string }>;
};

/**
 * A vacancy as the public site receives it. The contact fields are internal:
 * `contact_email` is where the vacancy page's contact form is delivered,
 * server-side, and none of the three is shown publicly (BR-24).
 */
export type PublicVacancy = Omit<Vacancy, "contact_email" | "contact_name" | "contact_phone">;

// Optional: Full Directus Schema map (only collections you use)
export type Schema = {
  directus_users: AppUser[];
  company: Company[];
  booths: Booth[];
  forms: Form[];
  form_versions: FormVersion[];
  form_responses: FormResponse[];
  students: Student[];
  drinks: Drink[];
  orders: Order[];
  zones: Zone[];
  floorplans: Floorplan[];
  career_event_option: CareerEventOption[];
  career_event_page: CareerEventPage[];
  attendant_scans: AttendantScan[];
  zones_Booths: { id: number | string; zones_id: string | Zone; Booths_id: string | Booth }[];
  academic_year: AcademicYear[];
  cv_book: CVBook[];
  CV_Book: CVBook[];
  career_event: CareerEvent[];
  career_sub_option: CareerSubOption[];
  master: Master[];
  faculty: Faculty[];
  Booths: Booth[];
  Floorplan: Floorplan[];
  company_user_requests: CompanyUserRequest[];
  ordering_settings: { id?: string; company_ordering_enabled?: boolean }[];
  event_checkins: EventCheckin[];
  signage_screens: SignageScreen[];
  signage_media: SignageMedia[];
  signage_schedule_slots: SignageScheduleSlot[];
  vacancies: Vacancy[];
  vacancy_types: VacancyType[];
  vacancy_sectors: VacancySector[];
  vacancy_section_config: VacancySectionConfig[];
  vacancies_masters: { id: number | string; vacancies_id: string | Vacancy; master_id: string | Master }[];
  vacancies_sectors: {
    id?: number | string;
    vacancies_id?: string | Vacancy;
    sector_id?: string | VacancySector;
    vacancy_sectors_id?: string | VacancySector;
  }[];
};
