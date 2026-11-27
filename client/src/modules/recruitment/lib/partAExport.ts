/** The export starts with a fresh server bundle, never a cached/editable profile. */
export const isPartAField=(key:string)=>!/^(b[1-8]|c[1-3])/.test(key)&&key!=="selectedApproversForSubmission";
export function clearPartA<T extends Record<string,any>>(data:T,empty:T):T{
  const next={...data};
  for(const key of Object.keys(empty))if(isPartAField(key))(next as any)[key]=empty[key];
  return next;
}
export function partAExportPatch(bundle:Record<string,any>):Record<string,any>{
  const c=bundle.core??{},p=bundle.personal??{},a=bundle.address??{},f=bundle.family??{},n=bundle.nok??{};
  const attachments=(items:any[]=[])=>items.map(att=>({id:att.attUuid||String(att.id),name:att.fileName||"",
    type:att.fileType||"",size:att.fileSize||0,data:att.fileData||""}));
  return {
    firstName:c.firstName||"",middleName:c.middleName||"",familyName:c.familyName||"",gender:c.gender||"",
    dateOfBirth:c.dob||"",nationality:c.nationalityName||c.nationalityUuid||"",presentRank:c.presentRank||"",
    rankAppliedFor:c.rankAppliedFor||"",fileNo:c.fileNo||"",screeningDate:c.screeningDate||"",uploadedPhoto:c.uploadedPhoto||"",
    placeOfBirthCity:p.placeOfBirthCity||"",placeOfBirthCountry:p.placeOfBirthCountryName||p.placeOfBirthCountryUuid||"",
    heightCm:p.heightCm||"",weightKg:p.weightKg||"",nativeLanguage:p.nativeLanguageName||p.nativeLanguageUuid||"",
    foreignLanguages:p.foreignLanguages||"",englishProficiency:p.englishProficiency||"",manningAgent:p.manningAgent||"",
    ageInYears:p.ageInYears||"",countryOfResidence:a.countryOfResidenceName||a.countryOfResidenceUuid||"",
    nearestAirport:a.nearestAirport||"",residentialAddressLine1:a.addressLine1||"",residentialAddressLine2:a.addressLine2||"",
    contactLandline:a.contactLandline||"",mobile:a.mobile||"",email:a.email||"",
    maritalStatus:f.maritalStatus||"",numberOfDependentChildren:f.numDependentChildren||"",fatherName:f.fatherName||"",
    motherName:f.motherName||"",spouseFirstName:f.spouseFirstName||"",spouseMiddleName:f.spouseMiddleName||"",
    spouseFamilyName:f.spouseFamilyName||"",spouseDateOfBirth:f.spouseDob||"",
    nokFirstName:n.firstName||"",nokMiddleName:n.middleName||"",nokFamilyName:n.familyName||"",
    nokTelephone:n.telephone||"",nokEmail:n.email||"",nokAddress:n.address||"",nokRelationship:n.relationship||"",
    children:(bundle.children??[]).map((r:any)=>({id:r.childUuid,firstName:r.firstName||"",middleName:r.middleName||"",
      familyName:r.familyName||"",dateOfBirth:r.dob||"",gender:r.gender||""})),
    vesselType:(bundle.vesselTypes??[]).map((r:any)=>r.vesselTypeName||r.vesselTypeUuid).filter(Boolean),
    documents:(bundle.documents??[]).map((r:any)=>({id:r.docUuid,documentId:r.documentId||"",document:r.documentName||"",
      number:r.number||"",issued:r.issued||"",expiry:r.expiry||"",issuingAuthority:r.issuingAuthority||"",
      attachments:attachments(r.attachments)})),
    visas:(bundle.visas??[]).map((r:any)=>({id:r.visaUuid,countryId:r.countryUuid||"",countryName:r.countryName,
      issuingCountry:r.countryName||r.countryUuid||"",serialNo:r.serialNo||"",issued:r.issued||"",expiry:r.expiry||"",
      visaType:r.visaType||"",source:r.source==="database"?"database":"manual",attachments:attachments(r.attachments)})),
    education:(bundle.education??[]).map((r:any)=>({id:r.eduUuid,dateOfCompletion:r.dateOfCompletion||"",
      schoolCollegeUniversity:r.institution||"",subjectsField:r.subjectsField||"",qualifications:r.qualifications||"",
      attachments:attachments(r.attachments)})),
    licenses:(bundle.licenses??[]).map((r:any)=>({...r,id:r.licUuid,attachments:attachments(r.attachments)})),
    trainingCourses:(bundle.training??[]).map((r:any)=>({...r,id:r.trainUuid,attachments:attachments(r.attachments)})),
    seaService:(bundle.seaService??[]).map((r:any)=>({...r,id:r.seaUuid,from:r.fromDate||"",to:r.toDate||"",
      vesselType:r.vesselTypeName||r.vesselTypeUuid||"",attachments:attachments(r.attachments)})),
    additionalInfo:(bundle.additionalInfo??[]).map((r:any)=>({...r,id:r.infoUuid,attachments:attachments(r.attachments)})),
  };
}
