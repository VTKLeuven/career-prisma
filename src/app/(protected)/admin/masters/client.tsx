"use client";

import { ResourceManager } from "@/components/admin/ResourceManager";
import type { ResourceConfig } from "@/components/admin/types";
import {
  createMasterAction,
  updateMasterAction,
  deleteMasterAction,
} from "@/app/actions/masters";
import type { Master } from "@/lib/schema";
import { STUDY_PROGRAMMES, labelForProgramme } from "@/lib/study-options";
import Image from "next/image";

// "other" is not an SSO value (see study-options.ts), so there is nothing to link it to.
const PROGRAMME_OPTIONS = STUDY_PROGRAMMES.filter((p) => p.value !== "other").map((p) => ({
  value: p.value,
  label: p.labelEn,
}));

export default function MastersClient({ initialMasters }: { initialMasters: Master[] }) {
  const config: ResourceConfig<Master> = {
    singular: "Master",
    getId: (m) => String(m.id),
    getLabel: (m) => m.name,
    searchKeys: ["name", "short_name"],
    columns: [
      {
        key: "logo",
        label: "Logo",
        sortable: false,
        render: (m) =>
          m.logo ? (
            <Image
              src={`/api/files/${m.logo}`}
              alt={m.name}
              width={32}
              height={32}
              className="h-8 w-8 rounded object-contain"
            />
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      { key: "name", label: "Name" },
      { key: "short_name", label: "Short name" },
      {
        key: "study_programme",
        label: "vtk.be programme",
        value: (m) => (m.study_programme ? labelForProgramme(m.study_programme) : null),
        filter: true,
        render: (m) =>
          m.study_programme ? labelForProgramme(m.study_programme) : <span className="text-muted-foreground">—</span>,
      },
      {
        key: "students",
        label: "Students",
        align: "right",
        render: (m) => (m.students != null ? String(m.students) : "—"),
      },
    ],
    fields: [
      { name: "name", label: "Name", type: "text", required: true, trim: true },
      { name: "short_name", label: "Short name", type: "text", placeholder: "e.g. CW", trim: true },
      {
        name: "study_programme",
        label: "vtk.be study programme",
        type: "select",
        placeholder: "Not linked",
        options: PROGRAMME_OPTIONS,
        help: "Students whose vtk.be account lists this programme get this master filled in on forms with a Master Degrees question. Leave empty for masters vtk.be has no programme for.",
      },
      { name: "logo", label: "Logo", type: "image" },
      { name: "students", label: "Number of students", type: "number" },
      {
        name: "modules",
        label: "Modules",
        type: "richtext",
        help: "Optional formatted description of the modules.",
      },
      {
        name: "description",
        label: "Description (info button)",
        type: "richtext",
        help: "What this study direction is about, for companies. Shown behind the info button next to this master on the company guide form (Master Degrees questions) and on the Our students page. Leave empty to hide the button.",
      },
    ],
    actions: {
      create: createMasterAction,
      update: updateMasterAction,
      remove: deleteMasterAction,
    },
  };

  return <ResourceManager config={config} initialRows={initialMasters} />;
}
