import React from "react";
import { Plus, Trash2, Archive, ArchiveRestore } from "lucide-react";

type Rights = { create: boolean; edit: boolean; delete: boolean };
function containsIcon(node: React.ReactNode, icon: unknown): boolean {
  return React.Children.toArray(node).some(child => React.isValidElement(child) &&
    (child.type === icon || containsIcon((child.props as any).children, icon)));
}
/**
 * Keep inline-record input behavior consistent across the existing renderers.
 * Each record's stable local key selects Create for new rows, Edit for saved
 * rows. Buttons retain their independent action, including attachment viewing.
 */
export function crewControlRights(
  node: React.ReactNode, rights: Rights, saved: Map<string, boolean>, parentEditable = rights.edit,
): React.ReactNode {
  return React.Children.map(node, child => {
    if (!React.isValidElement(child)) return child;
    const props = child.props as any;
    const editable = child.key != null && saved.has(String(child.key))
      ? (saved.get(String(child.key)) ? rights.edit : rights.create) : parentEditable;
    if (props.onClick && !rights.delete && containsIcon(props.children, Trash2)) return null;
    if (props.onClick && !rights.delete && containsIcon(props.children, Archive)) return null;
    if (props.onClick && !rights.edit && containsIcon(props.children, ArchiveRestore)) return null;
    if (props.onClick && !rights.create && containsIcon(props.children, Plus)) return null;
    const controlled = props.onChange || props.onValueChange || props.onCheckedChange;
    return React.cloneElement(child as React.ReactElement<any>, {
      ...(controlled ? { disabled: props.disabled || !editable } : {}),
      ...(props.children !== undefined ? { children: crewControlRights(props.children, rights, saved, editable) } : {}),
    });
  });
}
