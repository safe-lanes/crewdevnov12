/** Error with an HTTP status and a message that is safe to show in the crew app. */
export class CrewMobileError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "CrewMobileError";
  }
}

/** Field problems (field name -> message) the crew member can correct in the form. */
export class SubmissionFieldsError extends CrewMobileError {
  constructor(public readonly fields: Record<string, string>) {
    super(400, "invalid_fields", Object.values(fields)[0] ?? "Please check the form.");
  }
}
