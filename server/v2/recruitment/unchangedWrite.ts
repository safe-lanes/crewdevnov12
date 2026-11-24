import {sql} from "drizzle-orm";
import {unavailable,type WriteContext} from "./remainingWriteAccess";
export const camelRecord=(row:any)=>Object.fromEntries(Object.entries(row).map(([key,value])=>[
  key.replace(/_([a-z])/g,(_m,c)=>c.toUpperCase()),value]));
/** A no-op is not an Edit. Return it only across the existing Office/module
 * read boundary, and never manufacture a read route for a grantless caller. */
export async function unchangedWrite(context:WriteContext,value:any,partA=false){
  await context.require(["view"],partA);
  const categories=[context.role.roleType,context.role.masterUserType].map(v=>String(v).trim().toLowerCase());
  if(categories.some(v=>!["office","sail admin"].includes(v)))unavailable();
  const grants=(await context.tx.execute(sql`SELECT a.canview FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m ON m.muid=a.menu_id WHERE a.role_id=${context.role.roleId}
    AND NOT coalesce(a.is_deleted,false) AND m.is_active AND NOT coalesce(m.is_deleted,false)
    AND lower(btrim(m.name))='recruitment'`)).rows;
  if(grants.length!==1||grants[0].canview!==true)unavailable();
  context.unchangedResponse=Array.isArray(value)?value.map(camelRecord):camelRecord(value);
}
