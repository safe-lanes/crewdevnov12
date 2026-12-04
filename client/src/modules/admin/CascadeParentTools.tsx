import { Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function CascadeParentTools({ id, label, marker, disabled, recruitment, onReset }: {
  id: string; label: string; marker: string; disabled: boolean; recruitment: boolean; onReset: () => void;
}) {
  return <>
    {" "}
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`About ${label} cascade`}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-sky-100 focus-visible:ring-2 focus-visible:ring-sky-600">
          <Info aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(25rem,85vw)] text-xs" align="start">
        Ticking fills available descendant actions, including collapsed sections. Unticking changes only this row.
        Individual changes are protected until Save or discard; they count as changed even when they match.
        Reset sections to match replaces editable descendants using this row's actions, after confirmation; this row is unchanged.
        Unavailable stored actions are preserved. Changing a source also changes its inherited mirrors.
        {recruitment && <> Parent ticks and Select All fill the four tabs only and never clear section denials.
          Section View denials apply in every status and output. Only the confirmed Reset sweeps section denials.</>}
      </PopoverContent>
    </Popover>
    <span className="ml-2 shrink-0 text-[10px] font-normal text-gray-600"
      data-testid={`cascade-marker-${id}`}>{marker}</span>
    <button type="button" disabled={disabled} onClick={onReset}
      data-testid={`cascade-reset-${id}`} aria-label={`Reset ${label} sections to match`}
      className="ml-2 shrink-0 whitespace-nowrap text-[10px] font-normal text-blue-700 underline disabled:text-gray-400">
      Reset sections to match
    </button>
  </>;
}
