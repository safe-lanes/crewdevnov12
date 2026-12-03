import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Copy, Download, KeyRound, Loader2, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { parseApiError } from "@/lib/syncUi";
import { SHIP_QUIET_DAYS, agoText, formatUtc, shipQuiet, type ShipItem } from "@/lib/syncHistoryUi";
import {
  defaultInstanceId, downloadBlob, fileNameFromDisposition, isHttpUrl, isValidInstanceId, normalizeInstanceId,
  unregisteredVessels,
} from "@/lib/shipProvisionUi";

// Ships (office only): register a ship, rotate its key, switch it on or off, and make
// the provisioning file that sets a new ship up. The office keeps only a hash of a key,
// so a key and its file exist only in this browser until the dialog is closed.
const BASE = "/api/v2/sync";
const refresh = () => queryClient.invalidateQueries({ queryKey: [BASE, "/ships"] });

const Mono = ({ children, max = 12 }: { children: string; max?: number }) =>
  <span className="font-mono text-xs" title={children}>{children.length > max ? `${children.slice(0, max)}…` : children}</span>;

interface IssuedKey { instanceId: string; apiKey: string; fresh: "registered" | "rotated" }

function OfficeAddress() {
  const { toast } = useToast();
  const q = useQuery<{ shoreUrl: string }>({ queryKey: [BASE, "/shore-url"], retry: false,
    queryFn: async () => (await apiRequest("GET", `${BASE}/shore-url`)).json() });
  const [draft, setDraft] = useState<string | null>(null);
  const saved = q.data?.shoreUrl ?? "";
  const value = draft ?? saved;
  const save = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `${BASE}/shore-url`, { shoreUrl: value.trim() })).json(),
    onSuccess: () => { setDraft(null); queryClient.invalidateQueries({ queryKey: [BASE, "/shore-url"] }); toast({ title: "Office address saved" }); },
    onError: (err) => toast({ title: "Not saved", description: parseApiError(err), variant: "destructive" }),
  });
  const bad = value.trim() !== "" && !isHttpUrl(value);
  return (
    <div className="rounded-md border p-3" data-testid="office-address">
      <div className="text-sm font-medium text-gray-900">Office address for vessels</div>
      <p className="pb-2 text-xs text-gray-500">The address a vessel uses to reach this office, for example https://office.example.com. It goes into every provisioning file. It may differ from the address you use in your browser.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input className="max-w-md" value={value} placeholder="https://office.example.com" onChange={(e) => setDraft(e.target.value)} data-testid="office-address-input" />
        <Button size="sm" disabled={draft === null || bad || save.isPending} onClick={() => save.mutate()} data-testid="office-address-save">
          {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
        </Button>
        {bad && <span className="text-xs text-red-600">Use a full address starting with http:// or https://</span>}
        {!bad && q.isSuccess && saved === "" && draft === null && <span className="text-xs text-amber-700" data-testid="office-address-missing">Not set: provisioning files cannot be made yet.</span>}
      </div>
    </div>
  );
}

function RegisterDialog({ open, onClose, registered, onIssued }: {
  open: boolean; onClose: () => void; registered: string[]; onIssued: (k: IssuedKey) => void;
}) {
  const { toast } = useToast();
  const vessels = useQuery<unknown>({ queryKey: ["/api/v2/masters/vessels"], enabled: open, retry: false });
  const options = unregisteredVessels(vessels.data, registered);
  const [vesselUuid, setVesselUuid] = useState("");
  const [instanceId, setInstanceId] = useState("");
  const [touched, setTouched] = useState(false);
  const reset = () => { setVesselUuid(""); setInstanceId(""); setTouched(false); };
  const register = useMutation({
    mutationFn: async () => (await apiRequest("POST", `${BASE}/ships`, { instanceId: normalizeInstanceId(instanceId), vesselUuid })).json() as Promise<{ instanceId: string; apiKey: string }>,
    onSuccess: (r) => { refresh(); reset(); onClose(); onIssued({ instanceId: r.instanceId, apiKey: r.apiKey, fresh: "registered" }); },
    onError: (err) => toast({ title: "Not registered", description: parseApiError(err), variant: "destructive" }),
  });
  const idOk = isValidInstanceId(instanceId);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { reset(); onClose(); } }}>
      <DialogContent data-testid="register-dialog">
        <DialogHeader>
          <DialogTitle>Register a ship</DialogTitle>
          <DialogDescription>Each vessel has one ship. You get its key once, and the file that sets the ship up.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <div className="pb-1 text-sm font-medium">Vessel</div>
            <Select value={vesselUuid} onValueChange={(v) => {
              setVesselUuid(v);
              if (!touched) setInstanceId(defaultInstanceId(options.find((o) => o.vesselUuid === v)?.name ?? ""));
            }}>
              <SelectTrigger data-testid="register-vessel"><SelectValue placeholder={vessels.isLoading ? "Loading…" : "Choose a vessel"} /></SelectTrigger>
              <SelectContent>
                {options.map((o) => <SelectItem key={o.vesselUuid} value={o.vesselUuid}>{o.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {vessels.isError && <div className="pt-1 text-xs text-red-600">Could not load vessels: {parseApiError(vessels.error)}</div>}
            {vessels.isSuccess && options.length === 0 && <div className="pt-1 text-xs text-gray-500">Every vessel already has a ship.</div>}
          </div>
          <div>
            <div className="pb-1 text-sm font-medium">Ship id</div>
            <Input value={instanceId} onChange={(e) => { setTouched(true); setInstanceId(e.target.value); }} placeholder="SHIP-NAME" data-testid="register-instance" />
            {instanceId !== "" && !idOk && <div className="pt-1 text-xs text-red-600">Must start with SHIP- followed by letters, digits, - or _ (up to 40).</div>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { reset(); onClose(); }}>Cancel</Button>
          <Button disabled={!vesselUuid || !idOk || register.isPending} onClick={() => register.mutate()} data-testid="register-submit">
            {register.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Register
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// The key is shown once. The file is made on request from the key held here.
function KeyDialog({ issued, onClose }: { issued: IssuedKey | null; onClose: () => void }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const download = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `${BASE}/ships/${encodeURIComponent(issued!.instanceId)}/bundle`, { apiKey: issued!.apiKey });
      const name = fileNameFromDisposition(res.headers.get("Content-Disposition"), `${issued!.instanceId}-provisioning.json.gz`);
      downloadBlob(name, await res.blob());
      return name;
    },
    onSuccess: (name) => toast({ title: "File downloaded", description: `${name}. Keep it private: it holds the ship's key.` }),
    onError: (err) => toast({ title: "File not made", description: parseApiError(err), variant: "destructive" }),
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(issued!.apiKey); setCopied(true); } catch { toast({ title: "Could not copy", description: "Select the key and copy it by hand.", variant: "destructive" }); }
  };
  return (
    <Dialog open={!!issued} onOpenChange={() => { /* closed only with the button */ }}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()} data-testid="key-dialog">
        <DialogHeader>
          <DialogTitle>{issued?.fresh === "rotated" ? "New key" : "Ship registered"}: {issued?.instanceId}</DialogTitle>
          <DialogDescription>
            <span className="flex items-start gap-2 text-amber-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              This key is shown only once and the office does not keep it. Download the provisioning file now, or save the key.</span>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-md border bg-gray-50 p-2">
            <KeyRound className="h-4 w-4 shrink-0 text-gray-500" />
            <code className="min-w-0 flex-1 break-all text-xs" data-testid="issued-key">{issued?.apiKey}</code>
            <Button variant="outline" size="sm" onClick={copy} data-testid="copy-key"><Copy className="mr-1 h-3 w-3" />{copied ? "Copied" : "Copy"}</Button>
          </div>
          <Button onClick={() => download.mutate()} disabled={download.isPending} data-testid="download-bundle">
            {download.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Download provisioning file
          </Button>
          <p className="text-xs text-gray-500">The file holds the key and the vessel's reference data. Carry it to the ship (USB or e-mail) and import it there. Treat it like a password.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setCopied(false); onClose(); }} data-testid="key-done">I have saved it, close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ShipsAdminTab() {
  const { toast } = useToast();
  const q = useQuery<{ ships: ShipItem[] }>({ queryKey: [BASE, "/ships"], retry: false,
    queryFn: async () => (await apiRequest("GET", `${BASE}/ships`)).json() });
  const [registerOpen, setRegisterOpen] = useState(false);
  const [issued, setIssued] = useState<IssuedKey | null>(null);
  const [rotating, setRotating] = useState<ShipItem | null>(null);

  const rotate = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `${BASE}/ships/${encodeURIComponent(id)}/rotate-key`)).json() as Promise<{ instanceId: string; apiKey: string }>,
    onSuccess: (r) => { setRotating(null); refresh(); setIssued({ instanceId: r.instanceId, apiKey: r.apiKey, fresh: "rotated" }); },
    onError: (err) => { setRotating(null); toast({ title: "Key not changed", description: parseApiError(err), variant: "destructive" }); },
  });
  const setActive = useMutation({
    mutationFn: async (v: { id: string; active: boolean }) =>
      (await apiRequest("POST", `${BASE}/ships/${encodeURIComponent(v.id)}/${v.active ? "activate" : "deactivate"}`)).json(),
    onSuccess: () => refresh(),
    onError: (err) => toast({ title: "Not changed", description: parseApiError(err), variant: "destructive" }),
  });

  const ships = q.data?.ships ?? [];
  return (
    <div className="space-y-4" data-testid="tab-ships">
      <OfficeAddress />
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500">Ships registered with this office. A ship that has not called for {SHIP_QUIET_DAYS} days is flagged.</p>
        <Button size="sm" onClick={() => setRegisterOpen(true)} data-testid="register-ship"><Plus className="mr-1 h-4 w-4" />Register ship</Button>
      </div>
      {q.isLoading && <div className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>}
      {q.isError && <div className="py-6 text-sm text-red-600">Could not load ships: {parseApiError(q.error)}</div>}
      {q.data && ships.length === 0 && <div className="py-6 text-sm text-gray-500">No ships registered.</div>}
      {ships.length > 0 && (
        <Table>
          <TableHeader><TableRow>
            <TableHead>Ship</TableHead><TableHead>Vessel</TableHead><TableHead>Active</TableHead><TableHead>Last called</TableHead>
            <TableHead>Registered (UTC)</TableHead><TableHead className="text-right">Actions</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {ships.map((s) => (
              <TableRow key={s.instanceId} data-testid="ship-row">
                <TableCell>{s.instanceId}</TableCell>
                <TableCell><Mono max={36}>{s.vesselUuid}</Mono></TableCell>
                <TableCell>{s.isActive ? "Yes" : "No"}</TableCell>
                <TableCell>
                  {agoText(s.lastSeenAt)}{" "}
                  {shipQuiet(s) && <Badge variant="outline" className="border-amber-200 bg-amber-100 text-amber-800" data-testid="ship-quiet">Quiet</Badge>}
                </TableCell>
                <TableCell>{formatUtc(s.createdAt)}</TableCell>
                <TableCell className="space-x-2 text-right">
                  <Button variant="outline" size="sm" disabled={!s.isActive} onClick={() => setRotating(s)} data-testid="rotate-key">New key</Button>
                  <Button variant="outline" size="sm" disabled={setActive.isPending} onClick={() => setActive.mutate({ id: s.instanceId, active: !s.isActive })} data-testid="toggle-active">
                    {s.isActive ? "Deactivate" : "Activate"}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <RegisterDialog open={registerOpen} onClose={() => setRegisterOpen(false)} registered={ships.map((s) => s.vesselUuid)} onIssued={setIssued} />
      <KeyDialog issued={issued} onClose={() => setIssued(null)} />
      <AlertDialog open={!!rotating} onOpenChange={(o) => { if (!o) setRotating(null); }}>
        <AlertDialogContent data-testid="rotate-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Make a new key for {rotating?.instanceId}?</AlertDialogTitle>
            <AlertDialogDescription>The current key stops working at once. The ship cannot sync until its new key is set up there, by importing a new provisioning file.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={rotate.isPending} onClick={(e) => { e.preventDefault(); if (rotating) rotate.mutate(rotating.instanceId); }} data-testid="rotate-confirm">
              Make new key
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
