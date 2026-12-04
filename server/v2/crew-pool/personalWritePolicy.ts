import type {Request} from "express";
import {sql} from "drizzle-orm";
import {getDb} from "../db";
import {PERSONAL_CORE_FIELDS,PERSONAL_DETAIL_FIELDS} from "../../../shared/crew-personal-permissions";
import {personalVisible} from "./personalReadScope";

const same=(a:unknown,b:unknown)=>String(a??"").trim()===String(b??"").trim();
/** Called inside the existing parent-locked write transaction, before handlers. */
export async function changesPrivateParticulars(req:Request) {
  const parts=req.path.replace(/\/+$/,"").split("/").filter(Boolean);
  if(parts[0]!=="crew")return false;
  const family=parts[2];
  // Removing the subject also removes its particulars. Do not turn the
  // presence of private rows into a success/failure existence oracle.
  if(req.method==="DELETE"&&!family)return true;
  if(["address","family","children","next-of-kin"].includes(family))return true;
  if(family&&family!=="personal")return false;
  const body=req.body??{};
  const data=parts[1]==="with-data"?(body.crew??body):body;
  const fields=family==="personal"?PERSONAL_DETAIL_FIELDS:PERSONAL_CORE_FIELDS;
  const keys=[...fields].filter(key=>Object.hasOwn(data,key));
  // An unchanged-value exception is safe only for a reader. Otherwise a
  // guessed DOB could distinguish an exact match from a refused change.
  if(keys.length&&!personalVisible())return true;
  if(parts[1]==="with-data") {
    if(["address","familyInfo","family","children","nextOfKin"].some(key=>{
      const value=body[key];
      return Array.isArray(value)?value.length>0:value&&Object.values(value).some(v=>v!==null&&v!=="");
    }))return true;
    if(body.personalDetails&&[...PERSONAL_DETAIL_FIELDS].some(key=>
      body.personalDetails[key]!==undefined&&body.personalDetails[key]!==null&&body.personalDetails[key]!==""))return true;
  }
  if(!keys.length)return false;
  const table=family==="personal"?"crew_personal_details":"crew_members_v2";
  const existing=parts[1]&&parts[1]!=="with-data"?
    (await getDb().execute(sql`SELECT * FROM ${sql.raw(table)} WHERE crew_uuid=${parts[1]}
      AND NOT coalesce(is_deleted,false) LIMIT 1`)).rows[0] as Record<string,unknown>|undefined:undefined;
  return keys.some(key=>!same(data[key],existing?.[key.replace(/[A-Z]/g,c=>`_${c.toLowerCase()}`)]));
}
