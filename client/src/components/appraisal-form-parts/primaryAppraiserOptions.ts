import { useCallback } from "react";
import { useRankLookup } from "@/hooks/useRankLookup";

/**
 * Primary Appraiser choices (Part A) and the names shown for them (Part F). The saved values
 * (slugs) are unchanged. Choices that are ranks carry their Rank Master code, so their names
 * are shown as the current Rank Master label (Rank ID conversion); the text here is used
 * only while ranks load or when a code is missing. Other choices are shown as written.
 */
export const PRIMARY_APPRAISER_OPTIONS: ReadonlyArray<{ value: string; text: string; rankCode?: string }> = [
  { value: "master", text: "Master", rankCode: "R001" },
  { value: "chief-officer", text: "Chief Officer", rankCode: "R002" },
  { value: "chief-engineer", text: "Chief Engineer", rankCode: "R005" },
  { value: "2nd-engineer", text: "2nd Engineer", rankCode: "R006" },
  { value: "marine-superintendent", text: "Marine Superintendent" },
  { value: "technical-superintendent", text: "Technical Superintendent" },
  { value: "crew-manager", text: "Crew Manager" },
];

/** Name shown for a Primary Appraiser value; unknown values come back as "" (as before). */
export function usePrimaryAppraiserLabel() {
  const { labelFor } = useRankLookup();
  return useCallback(
    (value: string | null | undefined): string => {
      const option = PRIMARY_APPRAISER_OPTIONS.find((o) => o.value === (value ?? ""));
      return option ? labelFor(option.rankCode, option.text) : "";
    },
    [labelFor],
  );
}
