import {createContext,useContext,type ReactNode} from "react";
export const OPERATIONAL_COMPANY_FORMS_API="/api/v2/company-form-submissions";
export const CREW_DATABASE_COMPANY_FORMS_API="/api/v2/crew-pool/company-forms";
const ApiContext=createContext(OPERATIONAL_COMPANY_FORMS_API);
export const useCompanyFormsApiBase=()=>useContext(ApiContext);
export function CrewDatabaseCompanyFormsBoundary({children}:{children:ReactNode}) {
  return <ApiContext.Provider value={CREW_DATABASE_COMPANY_FORMS_API}>{children}</ApiContext.Provider>;
}
export function companyFormsApiBase(context?:{crewDatabase?:boolean}) {
  return context?.crewDatabase?CREW_DATABASE_COMPANY_FORMS_API:OPERATIONAL_COMPANY_FORMS_API;
}
