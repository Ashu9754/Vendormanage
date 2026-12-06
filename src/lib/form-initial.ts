import type { CandidateDTO } from "./services/candidates";
import type { VendorDTO } from "./services/vendors";

export function candidateInitial(c: CandidateDTO) {
  return {
    fullName: c.fullName,
    email: c.email,
    mobile: c.mobile,
    state: c.state,
    city: c.city,
    languageIds: c.languages.map((l) => l.id),
    skills: c.skills,
    experienceYears: String(c.experienceYears),
    vendorId: c.vendor?.id ?? "",
    bankAccountName: c.bank?.bankAccountName ?? "",
    bankAccountNumber: c.bank?.bankAccountNumber ?? "",
    bankIfsc: c.bank?.bankIfsc ?? "",
    bankName: c.bank?.bankName ?? "",
    upiId: c.bank?.upiId ?? "",
  };
}

export function vendorInitial(v: VendorDTO) {
  return {
    name: v.name,
    contactPerson: v.contactPerson,
    email: v.email,
    mobile: v.mobile,
    address: v.address,
    gstin: v.gstin ?? "",
    bankAccountName: v.bank?.bankAccountName ?? "",
    bankAccountNumber: v.bank?.bankAccountNumber ?? "",
    bankIfsc: v.bank?.bankIfsc ?? "",
    bankName: v.bank?.bankName ?? "",
  };
}
