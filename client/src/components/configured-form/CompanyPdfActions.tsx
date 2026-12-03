import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, Download, Printer, RefreshCw } from "lucide-react";
import { useState } from "react";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useAppDialog } from "@/hooks/use-app-dialog";
import { sailDate, sailUtcTimestamp } from "@shared/v2/forms-engine/displayFormatting";
import {useCompanyFormsApiBase,OPERATIONAL_COMPANY_FORMS_API} from "./CompanyFormsApiBoundary";

type PdfStatus = "disabled" | "pending" | "ready" | "failed" | "unavailable";
interface HandoverRecord {
  actorName: string;
  recordedAt: string;
  fileSha256: string;
  copyKind?: "original" | "void_notice";
  currentNotice?: boolean;
}
interface CompanyPdfStatus {
  status: PdfStatus;
  message: string;
  voided?: boolean;
  fileSha256?: string;
  originalFileSha256?: string;
  frozenRecordSha256?: string;
  documentReference?: string | null;
  canRetry: boolean;
  canFillIn: boolean;
  handovers: HandoverRecord[];
}

const statusMessages: Record<PdfStatus, string> = {
  disabled: "PDF generation for real forms is disabled until the sample layout is approved.",
  pending: "Your PDF is being prepared. Check again shortly.",
  ready: "Your PDF is ready to download or print.",
  failed: "The PDF could not be prepared. Retry the request or contact your administrator.",
  unavailable: "A PDF copy is not available for this form. Ask the office to review its saved evidence.",
};

function formatRecordedAt(value: string): string {
  return value && !Number.isNaN(new Date(value).getTime())
    ? sailUtcTimestamp(value)
    : "Date unavailable";
}

export function CompanyPdfActions({
  submissionUuid,
  completed,
  canFillIn,
  onChanged,
}: {
  submissionUuid: string;
  completed: boolean;
  canFillIn: boolean;
  onChanged?: () => void;
}) {
  const queryClient = useQueryClient();
  const apiBase=useCompanyFormsApiBase();
  const { ask, dialog } = useAppDialog();
  const [working, setWorking] = useState<"retry" | "handover" | "void-notice-handover" | "download" | "print" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const statusKey = apiBase===OPERATIONAL_COMPANY_FORMS_API?["company-form-pdf-status", submissionUuid]:["company-form-pdf-status",submissionUuid,apiBase];
  const statusQuery = useQuery({
    queryKey: statusKey,
    queryFn: async () => {
      const response = await apiRequest(
        "GET",
        `${apiBase}/${encodeURIComponent(submissionUuid)}/pdf/status`,
      );
      return await response.json() as CompanyPdfStatus;
    },
    enabled: Boolean(submissionUuid && completed),
    retry: false,
    staleTime: 0,
    refetchInterval: query => query.state.data?.status === "pending" ? 3000 : false,
  });
  const status = statusQuery.data;
  const refreshAfterAction = async () => {
    await queryClient.invalidateQueries({ queryKey: statusKey });
    onChanged?.();
  };
  const runAction = async (
    kind: "retry" | "handover" | "void-notice-handover",
    action: () => Promise<void>,
  ) => {
    setWorking(kind);
    setActionError(null);
    try {
      await action();
      await refreshAfterAction();
    } catch {
      setActionError(kind === "retry"
        ? "The retry request could not be completed. Please try again."
        : "The handover could not be recorded. Please try again.");
    } finally {
      setWorking(null);
    }
  };
  const fetchDocument = async (mode: "download" | "print") => {
    // Open synchronously in the click handler so the browser treats printing as
    // a user-initiated action rather than a popup.
    const printWindow = mode === "print" ? window.open("", "_blank") : null;
    if (mode === "print" && !printWindow) {
      setActionError("Allow pop-ups for this site, then select Print again.");
      return;
    }
    setWorking(mode);
    setActionError(null);
    try {
      const response = await apiRequest(
        "GET",
        `${apiBase}/${encodeURIComponent(submissionUuid)}/pdf`,
      );
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (mode === "download") {
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = `company-form-${submissionUuid}.pdf`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      } else if (printWindow) {
        printWindow.location.href = objectUrl;
      }
    } catch {
      printWindow?.close();
      setActionError(mode === "print"
        ? "The PDF could not be opened for printing. Please try again."
        : "The PDF could not be downloaded. Please try again.");
    } finally {
      setWorking(null);
    }
  };
  const retry = () => runAction("retry", async () => {
    await apiRequest(
      "POST",
      `${apiBase}/${encodeURIComponent(submissionUuid)}/pdf/retry`,
      {},
    );
  });
  const handover = async () => {
    if (!status?.fileSha256 || !await ask("Record that this PDF was handed to the seafarer?", {
      title: "Record PDF handover", actionLabel: "Record handover", cancelLabel: "Do not record",
    })) return;
    return runAction("handover", async () => {
      await apiRequest(
        "POST",
        `${apiBase}/${encodeURIComponent(submissionUuid)}/pdf/handover`,
        { fileSha256: status.fileSha256 },
      );
    });
  };
  const voidNoticeHandover = async () => {
    if (!status?.fileSha256 || !await ask("Record that the void notice was handed to the seafarer?", {
      title: "Record void notice handover", actionLabel: "Record handover", cancelLabel: "Do not record",
    })) return;
    return runAction("void-notice-handover", async () => {
      await apiRequest(
        "POST",
        `${apiBase}/${encodeURIComponent(submissionUuid)}/pdf/void-notice-handover`,
        { fileSha256: status.fileSha256 },
      );
    });
  };

  if (!completed) {
    return <p className="text-sm text-muted-foreground">Complete this form before requesting its PDF.</p>;
  }
  if (statusQuery.isPending) {
    return <div className="h-8 w-48 animate-pulse rounded bg-muted" role="status" aria-label="Checking PDF status" />;
  }
  if (statusQuery.error) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm text-destructive" role="alert">
        <AlertCircle className="h-4 w-4" aria-hidden="true" />
        <span>PDF status could not be loaded.</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void statusQuery.refetch()}>
          Check again
        </Button>
      </div>
    );
  }
  const currentStatus = status?.status ?? "unavailable";
  const isVoided = status?.voided === true;
  const originalHandover = status?.handovers.find((record) =>
    (record.copyKind ?? "original") === "original",
  );
  const currentNoticeHandover = status?.handovers.find((record) =>
    record.copyKind === "void_notice" && record.currentNotice === true,
  );

  return (
    <section className="space-y-3" aria-label="Company PDF">
      {dialog}
      {status?.documentReference && <p className="text-sm">Document reference: {status.documentReference}</p>}
      {isVoided && currentStatus === "ready" && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">
          <p className="font-semibold">Voided form — stored void notice copy</p>
          {status.originalFileSha256 && (
            <p className="mt-1 break-all text-xs">Original PDF SHA-256: {status.originalFileSha256}</p>
          )}
          {status.fileSha256 && (
            <p className="mt-1 break-all text-xs">Annotated void notice copy SHA-256: {status.fileSha256}</p>
          )}
        </div>
      )}
      <p className="text-sm text-muted-foreground" role="status">{statusMessages[currentStatus]}</p>
      {isVoided && originalHandover && !currentNoticeHandover && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">
          A copy was handed to the seafarer on {sailDate(originalHandover.recordedAt)}. The void notice has not been handed over.
        </p>
      )}
      {actionError && <p className="text-sm text-destructive" role="alert">{actionError}</p>}
      <div className="flex flex-wrap gap-2">
        {currentStatus === "ready" && (
          <>
            <Button type="button" size="sm" onClick={() => void fetchDocument("download")} disabled={working !== null}>
              <Download aria-hidden="true" /> {working === "download" ? "Preparing…" : isVoided ? "Download void notice copy" : "Download"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void fetchDocument("print")} disabled={working !== null}>
              <Printer aria-hidden="true" /> {working === "print" ? "Opening…" : isVoided ? "Print void notice copy" : "Print copy"}
            </Button>
            {!isVoided && canFillIn && status?.canFillIn && (
              <Button type="button" size="sm" variant="outline" onClick={() => void handover()} disabled={working !== null}>
                <Check aria-hidden="true" /> {working === "handover" ? "Recording…" : "Copy handed to seafarer"}
              </Button>
            )}
            {isVoided && canFillIn && status?.canFillIn && (
              <Button type="button" size="sm" variant="outline" onClick={() => void voidNoticeHandover()} disabled={working !== null}>
                <Check aria-hidden="true" /> {working === "void-notice-handover" ? "Recording…" : "Void notice handed to seafarer"}
              </Button>
            )}
          </>
        )}
        {status?.canRetry && (
          <Button type="button" size="sm" variant="outline" onClick={() => void retry()} disabled={working !== null}>
            <RefreshCw aria-hidden="true" /> {working === "retry" ? "Requesting…" : "Retry PDF"}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void statusQuery.refetch()}
          disabled={working !== null || statusQuery.isFetching}
        >
          Check status
        </Button>
      </div>
      {(status?.handovers?.length ?? 0) > 0 && (
        <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-medium">Handover records</h3>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {status?.handovers.map((record, index) => (
              <li key={`${record.recordedAt}-${record.fileSha256}-${index}`}>
                <span className="font-medium text-foreground">{record.actorName || "A user"}</span>
                {" · "}{formatRecordedAt(record.recordedAt)}
                {" · "}{record.copyKind === "void_notice" ? "Void notice copy" : "Original copy"}
                {record.copyKind === "void_notice" && record.currentNotice && " · Current notice"}
                <span className="mt-0.5 block break-all text-xs">File SHA-256: {record.fileSha256}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
