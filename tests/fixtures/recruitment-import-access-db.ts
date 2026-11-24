import {vi,expect} from "vitest";
import {PgDialect} from "drizzle-orm/pg-core";
import {masterUsers} from "../../shared/schema";
import {admRoleMasterAc} from "../../shared/v2/admin/schema";
const dialect=new PgDialect();
/** Unit-only persisted actor/grant model; real authorization and transactions run. */
export function importAccessDatabase(users:Record<string,unknown>[]){
  const queries:{sql:string;params:unknown[]}[]=[];
  const createRoles=new Set(["recruiter","manning agent"]);
  let transactionDb:unknown;
  const db={
    users,queries,createRoles,
    execute:vi.fn(async(query:any)=>{
      const statement=dialect.sqlToQuery(query);
      if(statement.sql.includes("FROM adm_roleaccess_ac")){
        const name=String(statement.params[0]).replace(/^role-/,"");
        return {rows:[{name:"In Progress",canview:true,cancreate:createRoles.has(name),canedit:false,candelete:false}]};
      }
      if(statement.sql.includes("FROM adm_recruitment_section_overrides"))return {rows:[]};
      throw Error(`Unexpected unit SQL: ${statement.sql}`);
    }),
    transaction:vi.fn(async(callback:(tx:unknown)=>Promise<unknown>)=>callback(transactionDb)),
    insert:vi.fn((_table:unknown)=>({values:vi.fn(async(_rows:unknown)=>{})})),
    select:vi.fn(()=>{
      let table:unknown,condition:{sql:string;params:unknown[]};
      const rows=()=>{
        if(table===masterUsers)return users.filter(row=>row.id===Number(condition.params[0]));
        const name=String(condition.params.at(-1));
        const user=users.find(row=>String(row.role??"").trim().toLowerCase()===name);
        return user?[{roleId:`role-${name}`,roleName:user.role,roleType:user.userType==="Office"?"Office":"External"}]:[];
      };
      const chain:any={
        from:(value:unknown)=>{expect([masterUsers,admRoleMasterAc]).toContain(value);table=value;return chain;},
        where:(value:any)=>{condition=dialect.sqlToQuery(value);queries.push(condition);return chain;},
        limit:async()=>rows(),
        then:(resolve:any,reject:any)=>Promise.resolve(rows()).then(resolve,reject),
      };
      return chain;
    }),
  };
  transactionDb=db;
  return db;
}
