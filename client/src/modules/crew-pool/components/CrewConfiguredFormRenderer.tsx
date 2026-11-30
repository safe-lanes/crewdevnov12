import React from "react";
import { ConfiguredFormRenderer, type ConfiguredFormRendererProps } from "@/components/configured-form/ConfiguredFormRenderer";
import { usePermissions } from "@/contexts/PermissionsContext";

/** G forms retain their responsibility/freeze checks as well as Crew Database actions. */
export function CrewConfiguredFormRenderer(props: ConfiguredFormRendererProps) {
  const { userType, isLoading, canCreate, canEdit, canDelete } = usePermissions();
  const office = !isLoading && !["ship", "vessel"].includes(String(userType).toLowerCase());
  const rights = {
    create: office && !!canCreate?.("Crew Database"),
    edit: office && !!canEdit?.("Crew Database"),
    delete: office && !!canDelete?.("Crew Database"),
  };
  const fixedParts = Object.fromEntries(Object.entries(props.fixedParts ?? {}).map(([key, node]) =>
    [key, React.isValidElement<{ readOnly?: boolean }>(node)
      ? React.cloneElement(node, { readOnly: node.props.readOnly || !rights.edit }) : node]));
  return <ConfiguredFormRenderer {...props} fixedParts={fixedParts}
    live={props.live ? { ...props.live, crewActionRights: rights } : undefined} />;
}
