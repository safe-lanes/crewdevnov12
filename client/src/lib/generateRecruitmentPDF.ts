import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';

interface FormData {
  uploadedPhoto: string;
  firstName: string;
  middleName: string;
  familyName: string;
  gender: string;
  nationality: string;
  presentRank: string;
  vesselType: string[];
  dateOfBirth: string;
  placeOfBirthCity: string;
  placeOfBirthCountry: string;
  ageInYears: string;
  heightCm: string;
  weightKg: string;
  nativeLanguage: string;
  foreignLanguages: string;
  englishProficiency: string;
  rankAppliedFor: string;
  manningAgent: string;
  fileNo: string;
  c3RecruitmentDate?: string;
  countryOfResidence: string;
  nearestAirport: string;
  residentialAddressLine1: string;
  residentialAddressLine2: string;
  contactLandline: string;
  mobile: string;
  email: string;
  maritalStatus: string;
  numberOfDependentChildren: string;
  fatherName: string;
  motherName: string;
  spouseFirstName: string;
  spouseMiddleName: string;
  spouseFamilyName: string;
  spouseDateOfBirth: string;
  children: Array<{
    firstName: string;
    middleName: string;
    familyName: string;
    dateOfBirth: string;
    gender: string;
  }>;
  nokFirstName: string;
  nokMiddleName: string;
  nokFamilyName: string;
  nokTelephone: string;
  nokEmail: string;
  nokAddress: string;
  nokRelationship: string;
  documents: Array<{
    id: string;
    documentId?: string;
    document: string;
    number: string;
    issued: string;
    expiry: string;
    issuingAuthority: string;
  }>;
  visas: Array<{
    id: string;
    countryId?: string;
    issuingCountry: string;
    serialNo: string;
    issued: string;
    expiry: string;
    visaType: string;
  }>;
  education: Array<{
    id: string;
    dateOfCompletion: string;
    schoolCollegeUniversity: string;
    subjectsField: string;
    qualifications: string;
  }>;
  licenses: Array<{
    id: string;
    licenseId?: string;
    certificateDocument: string;
    abbr: string;
    requirement: string;
    certificateNo: string;
    issuingAuthority: string;
    issued: string;
    expiry: string;
  }>;
  trainingCourses: Array<{
    id: string;
    courseId?: string;
    trainingCourse: string;
    abbr: string;
    requirement: string;
    certificateNo: string;
    issuingAuthority: string;
    issued: string;
    expiry: string;
  }>;
  seaService: Array<{
    id: string;
    vesselName: string;
    vesselType: string;
    deadweight: string;
    engineTypePower: string;
    ownerOperator: string;
    rank: string;
    from: string;
    to: string;
    periodMonths: string;
  }>;
  additionalInfo: Array<{
    id: string;
    information: string;
    response: string;
  }>;
  b1AgeMeetsCriteria: string;
  b1RankMeetsCriteria: string;
  b1CertificatesValid: string;
  b1Shortlisted: string;
  b1Comments: {[key: string]: Array<{user: string, text: string, id: string}>};
  b1SubmittedBy: string;
  b1SubmittedDate: string;
  b2ReferencesCompleted: string;
  b2EmployerFeedback: string;
  b2Comments: {[key: string]: Array<{user: string, text: string, id: string}>};
  b2References: Array<{id: string, date: string, nameDesignation: string, contactInfo: string}>;
  b2ReferenceItems: Array<{id: string, date?: string, nameDesignation?: string, contactInfo?: string}>;
  b2SubmittedBy: string;
  b2SubmittedDate: string;
  b3ChecksCompleted: string;
  b3Results: string;
  b3Comments: {[key: string]: Array<{user: string, text: string, id: string}>};
  b3Authorities: Array<{id: string, date?: string, authority?: string}>;
  b3SubmittedBy: string;
  b3SubmittedDate: string;
  b4CertificatesAuthenticated: string;
  b4Results: string;
  b4Comments: {[key: string]: Array<{user: string, text: string, id: string}>};
  b4Certs: Array<{id: string, date: string, certificate: string, authority: string}>;
  b4SubmittedBy: string;
  b4SubmittedDate: string;
  b5TestsCompleted: string;
  b5Comments: {[key: string]: Array<{user: string, text: string, id: string}>};
  b5Tests: Array<{id: string, date: string, subject: string, score: string, result: string}>;
  b5SubmittedBy: string;
  b5SubmittedDate: string;
  b6InterviewCompleted: string;
  b6Comments: {[key: string]: Array<{user: string, text: string, id: string}>};
  b6Interviews: Array<{id: string, date: string, interviewer: string, status: string, result: string, comments: string}>;
  b6InterviewComments: {[key: string]: string};
  b6SubmittedBy: string;
  b6SubmittedDate: string;
  b7TrainingNeeds: Array<{id: string, training: string, identifiedBy: string, category: string, status?: string, dueDate: string, comments: string}>;
  b7SubmittedBy: string;
  b7SubmittedDate: string;
  b8Shortlisted: string;
  b8Comments: {[key: string]: Array<{user: string, text: string, id: string}>};
  b8SubmittedBy: string;
  b8SubmittedDate: string;
  selectedApproversForSubmission: string[];
  approvalSubmittedBy: string;
  approvalSubmittedDate: string;
  screeningDate: string;
  c1Approvers: Array<{id: string, date: string, approver: string, status: string, approval: string, comments?: string}>;
  c2VesselTypes: string[];
  c2FleetGroups: string[];
  c3RecruitmentStatus: string;
  c3AssignedGroups: string[];
  c3SubmittedBy: string;
  c3SubmittedDate: string;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN = 40;
const CONTENT_WIDTH = A4_WIDTH - 2 * MARGIN;
const LINE_HEIGHT = 14;
const SECTION_SPACING = 16;
const PRIMARY_COLOR = rgb(22/255, 86/255, 158/255);
const PRIMARY_LIGHT = rgb(230/255, 240/255, 250/255);
const LIGHT_GRAY = rgb(0.96, 0.96, 0.96);
const BORDER_COLOR = rgb(0.82, 0.82, 0.82);
const TEXT_COLOR = rgb(0.15, 0.15, 0.15);
const LABEL_COLOR = rgb(0.35, 0.35, 0.35);
const FOOTER_Y = 25;

function formatDate(dateStr: string | undefined): string {
  if (!dateStr) return '';
  try {
    let date: Date;
    const ddmmyyyyMatch = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (ddmmyyyyMatch) {
      const [, dd, mm, yyyy] = ddmmyyyyMatch;
      date = new Date(parseInt(yyyy), parseInt(mm) - 1, parseInt(dd));
    } else {
      date = new Date(dateStr);
    }
    if (isNaN(date.getTime())) return dateStr;
    const day = date.getDate().toString().padStart(2, '0');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[date.getMonth()];
    const year = date.getFullYear();
    return `${day}-${month}-${year}`;
  } catch {
    return dateStr;
  }
}

function sanitizeText(text: string): string {
  return text.replace(/[\t\n\r]/g, ' ').replace(/[\x00-\x1F]/g, '');
}

function displayValue(value: string | undefined | null): string {
  if (!value || !value.trim()) return '-';
  return sanitizeText(value);
}

class PDFBuilder {
  private pdfDoc: PDFDocument;
  private currentPage: PDFPage;
  private font: PDFFont;
  private fontBold: PDFFont;
  private fontItalic: PDFFont;
  private yPosition: number;
  private pageNumber: number = 1;

  constructor(pdfDoc: PDFDocument, font: PDFFont, fontBold: PDFFont, fontItalic: PDFFont) {
    this.pdfDoc = pdfDoc;
    this.font = font;
    this.fontBold = fontBold;
    this.fontItalic = fontItalic;
    this.currentPage = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.yPosition = A4_HEIGHT - MARGIN;
  }

  checkPageBreak(requiredHeight: number = LINE_HEIGHT * 2): void {
    if (this.yPosition - requiredHeight < MARGIN + FOOTER_Y) {
      this.addNewPage();
    }
  }

  private addNewPage(): void {
    this.pageNumber++;
    this.currentPage = this.pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.yPosition = A4_HEIGHT - MARGIN;
  }

  finalizeDocument(): void {
    const totalPages = this.pdfDoc.getPageCount();
    const pages = this.pdfDoc.getPages();
    for (let i = 0; i < totalPages; i++) {
      const page = pages[i];
      page.drawLine({
        start: { x: MARGIN, y: FOOTER_Y + 10 },
        end: { x: MARGIN + CONTENT_WIDTH, y: FOOTER_Y + 10 },
        thickness: 0.3,
        color: BORDER_COLOR,
      });
      const pageText = `Page ${i + 1} of ${totalPages}`;
      const pageTextWidth = this.font.widthOfTextAtSize(pageText, 7);
      const centerX = MARGIN + (CONTENT_WIDTH - pageTextWidth) / 2;
      page.drawText(pageText, {
        x: centerX,
        y: FOOTER_Y,
        size: 7,
        font: this.font,
        color: LABEL_COLOR,
      });
    }
  }

  drawText(text: string, x: number, fontSize: number = 9, fontType: 'normal' | 'bold' | 'italic' = 'normal', color = TEXT_COLOR): void {
    const font = fontType === 'bold' ? this.fontBold : fontType === 'italic' ? this.fontItalic : this.font;
    this.currentPage.drawText(sanitizeText(text || ''), {
      x,
      y: this.yPosition,
      size: fontSize,
      font,
      color,
    });
  }

  drawTextAt(text: string, x: number, y: number, fontSize: number = 9, fontType: 'normal' | 'bold' | 'italic' = 'normal', color = TEXT_COLOR): void {
    const font = fontType === 'bold' ? this.fontBold : fontType === 'italic' ? this.fontItalic : this.font;
    this.currentPage.drawText(sanitizeText(text || ''), {
      x,
      y,
      size: fontSize,
      font,
      color,
    });
  }

  drawLine(x1: number, y1: number, x2: number, y2: number, thickness: number = 0.5, color = BORDER_COLOR): void {
    this.currentPage.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness,
      color,
    });
  }

  drawRect(x: number, y: number, width: number, height: number, fill: boolean = false): void {
    if (fill) {
      this.currentPage.drawRectangle({
        x,
        y,
        width,
        height,
        color: LIGHT_GRAY,
      });
    }
    this.currentPage.drawRectangle({
      x,
      y,
      width,
      height,
      borderColor: BORDER_COLOR,
      borderWidth: 0.5,
    });
  }

  drawFilledCircle(x: number, y: number, radius: number, color = PRIMARY_COLOR): void {
    this.currentPage.drawCircle({
      x,
      y,
      size: radius,
      color,
    });
  }

  drawEmptyCircle(x: number, y: number, radius: number): void {
    this.currentPage.drawCircle({
      x,
      y,
      size: radius,
      borderColor: BORDER_COLOR,
      borderWidth: 0.75,
    });
  }

  drawRadioButton(x: number, y: number, selected: boolean): number {
    this.drawEmptyCircle(x, y, 5);
    if (selected) {
      this.drawFilledCircle(x, y, 3, PRIMARY_COLOR);
    }
    return x + 10;
  }

  moveDown(amount: number = LINE_HEIGHT): void {
    this.yPosition -= amount;
    this.checkPageBreak();
  }

  getY(): number {
    return this.yPosition;
  }

  setY(y: number): void {
    this.yPosition = y;
  }

  async drawImage(base64Data: string, x: number, y: number, maxWidth: number, maxHeight: number): Promise<boolean> {
    try {
      if (!base64Data) return false;
      
      const base64Clean = base64Data.replace(/^data:image\/(png|jpeg|jpg);base64,/, '');
      const imageBytes = Uint8Array.from(atob(base64Clean), c => c.charCodeAt(0));
      
      let image;
      if (base64Data.includes('data:image/png')) {
        image = await this.pdfDoc.embedPng(imageBytes);
      } else {
        image = await this.pdfDoc.embedJpg(imageBytes);
      }
      
      const aspectRatio = image.width / image.height;
      let drawWidth = maxWidth;
      let drawHeight = maxWidth / aspectRatio;
      
      if (drawHeight > maxHeight) {
        drawHeight = maxHeight;
        drawWidth = maxHeight * aspectRatio;
      }
      
      this.currentPage.drawImage(image, {
        x,
        y: y - drawHeight,
        width: drawWidth,
        height: drawHeight,
      });
      return true;
    } catch (error) {
      console.error('Failed to embed image:', error);
      return false;
    }
  }

  drawSectionHeader(title: string): void {
    this.checkPageBreak(30);
    this.moveDown(SECTION_SPACING);
    this.drawText(title, MARGIN, 12, 'bold', PRIMARY_COLOR);
    this.moveDown(5);
    this.drawLine(MARGIN, this.yPosition, MARGIN + CONTENT_WIDTH, this.yPosition, 2, PRIMARY_COLOR);
    this.moveDown(LINE_HEIGHT);
  }

  drawPartHeader(title: string): void {
    this.checkPageBreak(25);
    this.moveDown(12);
    this.drawText(title, MARGIN, 11, 'bold', PRIMARY_COLOR);
    this.moveDown(3);
    this.drawLine(MARGIN, this.yPosition, MARGIN + CONTENT_WIDTH, this.yPosition, 0.5, PRIMARY_COLOR);
    this.moveDown(LINE_HEIGHT);
  }

  drawSubsectionHeader(title: string): void {
    this.checkPageBreak(25);
    this.moveDown(10);
    this.drawText(title, MARGIN, 10, 'bold', PRIMARY_COLOR);
    this.moveDown(LINE_HEIGHT);
  }

  drawLabelValue(label: string, value: string, x: number, width: number): void {
    this.drawTextAt(label, x, this.yPosition, 8, 'normal', LABEL_COLOR);
    this.drawTextAt(displayValue(value), x, this.yPosition - 12, 9, 'normal');
  }

  drawWrappedTextAt(text: string, x: number, y: number, maxWidth: number, fontSize: number = 9, fontType: 'normal' | 'bold' | 'italic' = 'normal', color = TEXT_COLOR): number {
    const font = fontType === 'bold' ? this.fontBold : fontType === 'italic' ? this.fontItalic : this.font;
    const lines = this.wrapText(sanitizeText(text || ''), maxWidth, fontSize);
    for (let i = 0; i < lines.length; i++) {
      this.currentPage.drawText(lines[i], { x, y: y - (i * 11), size: fontSize, font, color });
    }
    return lines.length;
  }

  private wrapText(text: string, maxWidth: number, fontSize: number): string[] {
    if (this.font.widthOfTextAtSize(text, fontSize) <= maxWidth) return [text];
    const words = text.split(/([,] )/);
    const lines: string[] = [];
    let currentLine = '';
    for (const word of words) {
      const testLine = currentLine + word;
      if (this.font.widthOfTextAtSize(testLine, fontSize) > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word.trimStart();
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) lines.push(currentLine);
    const result: string[] = [];
    for (const line of lines) {
      if (this.font.widthOfTextAtSize(line, fontSize) <= maxWidth) {
        result.push(line);
      } else {
        let remaining = line;
        while (remaining && this.font.widthOfTextAtSize(remaining, fontSize) > maxWidth) {
          let end = remaining.length;
          while (end > 1 && this.font.widthOfTextAtSize(remaining.slice(0, end), fontSize) > maxWidth) {
            end--;
          }
          result.push(remaining.slice(0, end));
          remaining = remaining.slice(end);
        }
        if (remaining) result.push(remaining);
      }
    }
    return result;
  }

  drawFieldRow(fields: Array<{label: string, value: string}>, colWidth: number = CONTENT_WIDTH / 3): void {
    const maxWidth = colWidth - 6;
    let maxLinesUsed = 1;
    const fieldLines: string[][] = [];
    for (const field of fields) {
      if (field.label) {
        const val = displayValue(field.value);
        const lines = this.wrapText(val, maxWidth, 9);
        fieldLines.push(lines);
        if (lines.length > maxLinesUsed) maxLinesUsed = lines.length;
      } else {
        fieldLines.push([]);
      }
    }
    const requiredHeight = LINE_HEIGHT * 2 + (maxLinesUsed > 1 ? (maxLinesUsed - 1) * 11 : 0);
    this.checkPageBreak(requiredHeight);
    let x = MARGIN;
    let fieldIdx = 0;
    for (const field of fields) {
      if (field.label) {
        this.drawTextAt(field.label, x, this.yPosition, 8, 'normal', LABEL_COLOR);
        const lines = fieldLines[fieldIdx];
        lines.forEach((line, lineIdx) => {
          this.drawTextAt(line, x, this.yPosition - 12 - (lineIdx * 11), 9, 'normal');
        });
      }
      fieldIdx++;
      x += colWidth;
    }
    this.moveDown(requiredHeight);
  }

  private drawCellDividers(colWidths: number[], rowY: number, rowHeight: number): void {
    let x = MARGIN;
    for (let i = 0; i < colWidths.length - 1; i++) {
      x += colWidths[i];
      this.drawLine(x, rowY, x, rowY + rowHeight, 0.3, BORDER_COLOR);
    }
  }

  drawTableHeader(headers: string[], colWidths: number[]): void {
    const fontSize = 7;
    const lineSpacing = 9;
    const cellPadding = 4;
    const headerLines: string[][] = [];
    let maxLines = 1;
    for (let i = 0; i < headers.length; i++) {
      const maxWidth = colWidths[i] - 8;
      const lines = this.wrapTableCell(sanitizeText(headers[i]), maxWidth, fontSize, this.fontBold);
      headerLines.push(lines);
      if (lines.length > maxLines) maxLines = lines.length;
    }
    const headerHeight = Math.max(20, cellPadding + maxLines * lineSpacing + 5);
    this.checkPageBreak(headerHeight + 5);
    let x = MARGIN;

    this.currentPage.drawRectangle({
      x: MARGIN,
      y: this.yPosition - headerHeight,
      width: CONTENT_WIDTH,
      height: headerHeight,
      color: PRIMARY_LIGHT,
    });
    this.currentPage.drawRectangle({
      x: MARGIN,
      y: this.yPosition - headerHeight,
      width: CONTENT_WIDTH,
      height: headerHeight,
      borderColor: BORDER_COLOR,
      borderWidth: 0.5,
    });

    this.drawCellDividers(colWidths, this.yPosition - headerHeight, headerHeight);

    for (let i = 0; i < headers.length; i++) {
      const lines = headerLines[i];
      for (let li = 0; li < lines.length; li++) {
        this.drawTextAt(lines[li], x + 4, this.yPosition - 11 - (li * lineSpacing), fontSize, 'bold', TEXT_COLOR);
      }
      x += colWidths[i];
    }
    this.moveDown(headerHeight);
  }

  private wrapTableCell(text: string, maxWidth: number, fontSize: number, measureFont?: PDFFont): string[] {
    const font = measureFont || this.font;
    if (font.widthOfTextAtSize(text, fontSize) <= maxWidth) return [text];
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let currentLine = '';
    for (const word of words) {
      const testLine = currentLine ? currentLine + ' ' + word : word;
      if (font.widthOfTextAtSize(testLine, fontSize) > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) lines.push(currentLine);
    const result: string[] = [];
    for (const line of lines) {
      if (font.widthOfTextAtSize(line, fontSize) <= maxWidth) {
        result.push(line);
      } else {
        let remaining = line;
        while (remaining && font.widthOfTextAtSize(remaining, fontSize) > maxWidth) {
          let end = remaining.length;
          while (end > 1 && font.widthOfTextAtSize(remaining.slice(0, end), fontSize) > maxWidth) {
            end--;
          }
          result.push(remaining.slice(0, end));
          remaining = remaining.slice(end);
        }
        if (remaining) result.push(remaining);
      }
    }
    return result;
  }

  drawTableRow(values: string[], colWidths: number[], rowHeight: number = 16): void {
    const fontSize = 7;
    const lineSpacing = 9;
    const cellPadding = 4;
    const cellLines: string[][] = [];
    let maxLines = 1;
    for (let i = 0; i < values.length; i++) {
      const maxWidth = colWidths[i] - 8;
      const val = displayValue(values[i]);
      const lines = this.wrapTableCell(val, maxWidth, fontSize);
      cellLines.push(lines);
      if (lines.length > maxLines) maxLines = lines.length;
    }
    const dynamicHeight = Math.max(rowHeight, cellPadding + maxLines * lineSpacing + 3);
    this.checkPageBreak(dynamicHeight + 5);
    let x = MARGIN;

    this.drawRect(MARGIN, this.yPosition - dynamicHeight, CONTENT_WIDTH, dynamicHeight);
    this.drawCellDividers(colWidths, this.yPosition - dynamicHeight, dynamicHeight);

    for (let i = 0; i < values.length; i++) {
      const lines = cellLines[i];
      for (let li = 0; li < lines.length; li++) {
        this.drawTextAt(lines[li], x + 4, this.yPosition - 11 - (li * lineSpacing), fontSize, 'normal', TEXT_COLOR);
      }
      x += colWidths[i];
    }
    this.moveDown(dynamicHeight);
  }

  drawRadioQuestion(label: string, options: Array<{label: string, value: string}>, selectedValue: string, hasNA: boolean = false): void {
    const radioAreaWidth = hasNA ? 190 : 130;
    const maxLabelWidth = CONTENT_WIDTH - radioAreaWidth - 10;
    const words = sanitizeText(label).split(' ');
    const lines: string[] = [];
    let currentLine = '';

    for (const word of words) {
      const testLine = currentLine + (currentLine ? ' ' : '') + word;
      const width = this.font.widthOfTextAtSize(testLine, 9);
      if (width > maxLabelWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) lines.push(currentLine);

    const totalHeight = lines.length * (LINE_HEIGHT + 2);
    this.checkPageBreak(Math.max(totalHeight, 20));

    const firstLineY = this.yPosition;
    this.drawText(lines[0], MARGIN, 9, 'normal', TEXT_COLOR);

    let x = MARGIN + CONTENT_WIDTH - radioAreaWidth;
    for (const option of options) {
      const isSelected = selectedValue?.toLowerCase() === option.value.toLowerCase();
      const nextX = this.drawRadioButton(x, firstLineY + 3, isSelected);
      this.drawTextAt(option.label, nextX + 2, firstLineY, 8, 'normal', TEXT_COLOR);
      x += hasNA ? 60 : 55;
    }

    for (let i = 1; i < lines.length; i++) {
      this.moveDown(LINE_HEIGHT + 2);
      this.drawText(lines[i], MARGIN, 9, 'normal', TEXT_COLOR);
    }
    this.moveDown(LINE_HEIGHT + 4);
  }

  drawComment(user: string, text: string): void {
    if (!text || !text.trim()) return;
    this.checkPageBreak(30);
    this.drawText(`${user}:`, MARGIN + 20, 8, 'bold', LABEL_COLOR);
    this.moveDown(12);
    
    const maxWidth = CONTENT_WIDTH - 40;
    const words = sanitizeText(text).split(' ');
    let line = '';
    
    for (const word of words) {
      const testLine = line + (line ? ' ' : '') + word;
      const width = this.fontItalic.widthOfTextAtSize(testLine, 8);
      if (width > maxWidth && line) {
        this.drawText(line, MARGIN + 20, 8, 'italic', LABEL_COLOR);
        this.moveDown(12);
        line = word;
      } else {
        line = testLine;
      }
    }
    if (line) {
      this.drawText(line, MARGIN + 20, 8, 'italic', LABEL_COLOR);
      this.moveDown(12);
    }
  }

  drawSubmissionInfo(submittedBy: string, submittedDate: string): void {
    if (submittedBy || submittedDate) {
      this.moveDown(8);
      this.checkPageBreak();
      const text = `Submitted by: ${displayValue(submittedBy)}${submittedDate ? ` on ${formatDate(submittedDate)}` : ''}`;
      this.drawText(text, MARGIN, 8, 'italic', LABEL_COLOR);
      this.moveDown(LINE_HEIGHT);
    }
  }

  drawCommentsForQuestion(comments: {[key: string]: Array<{user: string, text: string, id: string}>}, questionId: string): void {
    const questionComments = comments?.[questionId];
    if (questionComments && questionComments.length > 0) {
      for (const comment of questionComments) {
        this.drawComment(comment.user, comment.text);
      }
    }
  }
}

export async function generateRecruitmentPDF(formData: FormData, candidateName: string, visibleSections: number[],includePartA=true,visiblePartC=[1,2,3]): Promise<void> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const builder = new PDFBuilder(pdfDoc, font, fontBold, fontItalic);

  builder.drawText('RECRUITMENT APPLICATION FORM', MARGIN, 14, 'bold', PRIMARY_COLOR);
  builder.moveDown(LINE_HEIGHT * 2);

  if(includePartA)await drawPartA(builder, formData);
  drawPartB(builder, formData, visibleSections);
  if(visiblePartC.length)drawPartC(builder, formData,visiblePartC);

  builder.finalizeDocument();

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Recruitment_Form_${candidateName.replace(/\s+/g, '_')}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

async function drawPartA(builder: PDFBuilder, formData: FormData): Promise<void> {
  builder.drawSectionHeader('PART A - SEAFARER\'S PARTICULARS');

  builder.drawPartHeader('A1 — Seafarers\' Particulars');
  builder.drawSubsectionHeader('A1.1 General Particulars');
  
  builder.checkPageBreak(130);
  
  const photoX = MARGIN;
  const photoY = builder.getY();
  const photoWidth = 80;
  const photoHeight = 100;
  
  let photoDrawn = false;
  if (formData.uploadedPhoto) {
    photoDrawn = await builder.drawImage(formData.uploadedPhoto, photoX, photoY, photoWidth, photoHeight);
  }
  
  if (!photoDrawn) {
    builder.drawRect(photoX, photoY - photoHeight, photoWidth, photoHeight);
    builder.drawTextAt('No Photo', photoX + 18, photoY - 55, 8, 'normal', LABEL_COLOR);
  }
  
  const fieldStartX = MARGIN + photoWidth + 20;
  const fieldColWidth = (CONTENT_WIDTH - photoWidth - 20) / 3;
  
  let currentY = builder.getY();
  const safeMinY = MARGIN + 30;
  
  if (currentY > safeMinY) {
    builder.drawTextAt('First Name', fieldStartX, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formData.firstName), fieldStartX, currentY - 12, 9, 'normal');
    
    builder.drawTextAt('Middle Name', fieldStartX + fieldColWidth, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formData.middleName), fieldStartX + fieldColWidth, currentY - 12, 9, 'normal');
    
    builder.drawTextAt('Family Name', fieldStartX + fieldColWidth * 2, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formData.familyName), fieldStartX + fieldColWidth * 2, currentY - 12, 9, 'normal');
  }
  
  currentY -= 30;
  if (currentY > safeMinY) {
    builder.drawTextAt('Gender', fieldStartX, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formData.gender), fieldStartX, currentY - 12, 9, 'normal');
    
    builder.drawTextAt('Nationality', fieldStartX + fieldColWidth, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formData.nationality), fieldStartX + fieldColWidth, currentY - 12, 9, 'normal');
    
    builder.drawTextAt('Present Rank', fieldStartX + fieldColWidth * 2, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formData.presentRank), fieldStartX + fieldColWidth * 2, currentY - 12, 9, 'normal');
  }
  
  currentY -= 30;
  if (currentY > safeMinY) {
    builder.drawTextAt('Date of birth', fieldStartX, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formatDate(formData.dateOfBirth)), fieldStartX, currentY - 12, 9, 'normal');
    
    builder.drawTextAt('Age( Years )', fieldStartX + fieldColWidth, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formData.ageInYears), fieldStartX + fieldColWidth, currentY - 12, 9, 'normal');
    
    builder.drawTextAt('Place of birth( City )', fieldStartX + fieldColWidth * 2, currentY, 8, 'normal', LABEL_COLOR);
    builder.drawTextAt(displayValue(formData.placeOfBirthCity), fieldStartX + fieldColWidth * 2, currentY - 12, 9, 'normal');
  }
  
  builder.setY(Math.min(currentY - 25, photoY - photoHeight - 10));

  const baseRowSpacing = 28;
  const col1MaxWidth = photoWidth;
  currentY = builder.getY();

  builder.drawTextAt('Rank Applied For', MARGIN, currentY, 8, 'normal', LABEL_COLOR);
  const rankLines = builder.drawWrappedTextAt(displayValue(formData.rankAppliedFor), MARGIN, currentY - 12, col1MaxWidth);
  builder.drawTextAt('Place of birth( Country )', fieldStartX, currentY, 8, 'normal', LABEL_COLOR);
  builder.drawTextAt(displayValue(formData.placeOfBirthCountry), fieldStartX, currentY - 12, 9, 'normal');
  builder.drawTextAt('Height( Cm )', fieldStartX + fieldColWidth, currentY, 8, 'normal', LABEL_COLOR);
  builder.drawTextAt(displayValue(formData.heightCm), fieldStartX + fieldColWidth, currentY - 12, 9, 'normal');
  builder.drawTextAt('Weight( kg )', fieldStartX + fieldColWidth * 2, currentY, 8, 'normal', LABEL_COLOR);
  builder.drawTextAt(displayValue(formData.weightKg), fieldStartX + fieldColWidth * 2, currentY - 12, 9, 'normal');

  let row1Height = Math.max(baseRowSpacing, 12 + rankLines * 11 + 5);
  currentY -= row1Height;
  builder.setY(currentY);
  builder.checkPageBreak(baseRowSpacing);
  currentY = builder.getY();

  builder.drawTextAt('Vessel Type', MARGIN, currentY, 8, 'normal', LABEL_COLOR);
  const vesselLines = builder.drawWrappedTextAt(displayValue(formData.vesselType?.join(', ') || ''), MARGIN, currentY - 12, col1MaxWidth);
  builder.drawTextAt('Native Language', fieldStartX, currentY, 8, 'normal', LABEL_COLOR);
  builder.drawTextAt(displayValue(formData.nativeLanguage), fieldStartX, currentY - 12, 9, 'normal');
  builder.drawTextAt('English Proficiency', fieldStartX + fieldColWidth, currentY, 8, 'normal', LABEL_COLOR);
  builder.drawTextAt(displayValue(formData.englishProficiency), fieldStartX + fieldColWidth, currentY - 12, 9, 'normal');
  builder.drawTextAt('Foreign Languages', fieldStartX + fieldColWidth * 2, currentY, 8, 'normal', LABEL_COLOR);
  builder.drawTextAt(displayValue(formData.foreignLanguages), fieldStartX + fieldColWidth * 2, currentY - 12, 9, 'normal');

  let row2Height = Math.max(baseRowSpacing, 12 + vesselLines * 11 + 5);
  currentY -= row2Height;
  builder.setY(currentY);
  builder.checkPageBreak(baseRowSpacing);
  currentY = builder.getY();

  builder.drawTextAt('File No', MARGIN, currentY, 8, 'normal', LABEL_COLOR);
  const fileLines = builder.drawWrappedTextAt(displayValue(formData.fileNo), MARGIN, currentY - 12, col1MaxWidth);
  builder.drawTextAt('Manning Agent', fieldStartX, currentY, 8, 'normal', LABEL_COLOR);
  builder.drawTextAt(displayValue(formData.manningAgent), fieldStartX, currentY - 12, 9, 'normal');

  let row3Height = Math.max(baseRowSpacing, 12 + fileLines * 11 + 5);
  builder.setY(currentY - row3Height);

  builder.drawSubsectionHeader('A1.2 Address & Contact Info');
  builder.drawFieldRow([
    { label: 'Country of Residence', value: formData.countryOfResidence },
    { label: 'Nearest Airport', value: formData.nearestAirport },
    { label: 'Mobile', value: formData.mobile },
    { label: 'Email', value: formData.email },
  ], CONTENT_WIDTH / 4);
  builder.drawFieldRow([
    { label: 'Residential Address Line 1( House No./Building/Street )', value: formData.residentialAddressLine1 },
    { label: 'Residential Address Line 2( City, State, PIN )', value: formData.residentialAddressLine2 },
  ], CONTENT_WIDTH / 2);
  builder.drawFieldRow([
    { label: 'Contact Landline', value: formData.contactLandline },
    { label: '', value: '' },
    { label: '', value: '' },
    { label: '', value: '' },
  ], CONTENT_WIDTH / 4);

  builder.drawSubsectionHeader('A1.3 Family and NOK');
  builder.drawFieldRow([
    { label: 'Marital Status', value: formData.maritalStatus },
    { label: 'No. of Dependant Children', value: formData.numberOfDependentChildren },
    { label: 'Father\'s Name', value: formData.fatherName },
    { label: 'Mother\'s Name', value: formData.motherName },
  ], CONTENT_WIDTH / 4);
  builder.drawFieldRow([
    { label: 'Spouse First Name', value: formData.spouseFirstName },
    { label: 'Spouse Middle Name', value: formData.spouseMiddleName },
    { label: 'Spouse Family Name', value: formData.spouseFamilyName },
    { label: 'Spouse Date of Birth', value: formatDate(formData.spouseDateOfBirth) },
  ], CONTENT_WIDTH / 4);
  
  builder.checkPageBreak(50);
  builder.drawText('Children Information:', MARGIN, 9, 'bold');
  builder.moveDown(LINE_HEIGHT);
  if (formData.children && formData.children.length > 0) {
    const childColWidths = [CONTENT_WIDTH * 0.25, CONTENT_WIDTH * 0.20, CONTENT_WIDTH * 0.25, CONTENT_WIDTH * 0.18, CONTENT_WIDTH * 0.12];
    builder.drawTableHeader(['First Name', 'Middle Name', 'Family Name', 'Date of Birth', 'Gender'], childColWidths);
    for (const child of formData.children) {
      builder.drawTableRow([
        child.firstName || '',
        child.middleName || '',
        child.familyName || '',
        formatDate(child.dateOfBirth),
        child.gender || '',
      ], childColWidths);
    }
  } else {
    builder.drawText('No children recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }
  
  builder.moveDown(10);
  builder.drawText('Next of Kin:', MARGIN, 9, 'bold');
  builder.moveDown(LINE_HEIGHT);
  builder.drawFieldRow([
    { label: 'NOK: First Name', value: formData.nokFirstName },
    { label: 'NOK: Middle Name', value: formData.nokMiddleName },
    { label: 'NOK: Family Name', value: formData.nokFamilyName },
    { label: 'NOK: Email', value: formData.nokEmail },
  ], CONTENT_WIDTH / 4);
  builder.drawFieldRow([
    { label: 'NOK: Address', value: formData.nokAddress },
    { label: 'NOK: Relationship', value: formData.nokRelationship },
    { label: 'NOK: Tel', value: formData.nokTelephone },
    { label: '', value: '' },
  ], CONTENT_WIDTH / 4);

  builder.drawPartHeader('A2 — Travel & ID Documents');
  builder.drawSubsectionHeader('A2.1 Travel & Identification Documents');
  if (formData.documents && formData.documents.length > 0) {
    const docColWidths = [CONTENT_WIDTH * 0.25, CONTENT_WIDTH * 0.15, CONTENT_WIDTH * 0.15, CONTENT_WIDTH * 0.15, CONTENT_WIDTH * 0.30];
    builder.drawTableHeader(['Document', 'Number', 'Issued', 'Expiry', 'Issuing Authority'], docColWidths);
    for (const doc of formData.documents) {
      builder.drawTableRow([
        doc.document || '',
        doc.number || '',
        formatDate(doc.issued),
        formatDate(doc.expiry),
        doc.issuingAuthority || '',
      ], docColWidths);
    }
  } else {
    builder.drawText('No documents recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }

  builder.drawSubsectionHeader('A2.2 Visas');
  if (formData.visas && formData.visas.length > 0) {
    const visaColWidths = [CONTENT_WIDTH * 0.25, CONTENT_WIDTH * 0.20, CONTENT_WIDTH * 0.15, CONTENT_WIDTH * 0.15, CONTENT_WIDTH * 0.25];
    builder.drawTableHeader(['Issuing Country', 'Serial No', 'Issued', 'Expiry', 'Visa Type'], visaColWidths);
    for (const visa of formData.visas) {
      builder.drawTableRow([
        visa.issuingCountry || '',
        visa.serialNo || '',
        formatDate(visa.issued),
        formatDate(visa.expiry),
        visa.visaType || '',
      ], visaColWidths);
    }
  } else {
    builder.drawText('No visas recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }

  builder.drawPartHeader('A3 — Training & Certificates');
  builder.drawSubsectionHeader('A3.1 Education');
  if (formData.education && formData.education.length > 0) {
    const eduColWidths = [CONTENT_WIDTH * 0.25, CONTENT_WIDTH * 0.25, CONTENT_WIDTH * 0.32, CONTENT_WIDTH * 0.18];
    builder.drawTableHeader(['Qualifications', 'Subjects/Field', 'School/College/University', 'Date of Completion'], eduColWidths);
    for (const edu of formData.education) {
      builder.drawTableRow([
        edu.qualifications || '',
        edu.subjectsField || '',
        edu.schoolCollegeUniversity || '',
        formatDate(edu.dateOfCompletion),
      ], eduColWidths);
    }
  } else {
    builder.drawText('No education records', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }

  builder.drawSubsectionHeader('A3.2 License & DCE');
  if (formData.licenses && formData.licenses.length > 0) {
    const licColWidths = [CONTENT_WIDTH * 0.24, CONTENT_WIDTH * 0.08, CONTENT_WIDTH * 0.10, CONTENT_WIDTH * 0.12, CONTENT_WIDTH * 0.18, CONTENT_WIDTH * 0.14, CONTENT_WIDTH * 0.14];
    builder.drawTableHeader(['Certificate/Document', 'Abbr', 'Requirement', 'Certificate No', 'Issuing Authority', 'Issued', 'Expiry'], licColWidths);
    for (const lic of formData.licenses) {
      builder.drawTableRow([
        lic.certificateDocument || '',
        lic.abbr || '',
        lic.requirement || '',
        lic.certificateNo || '',
        lic.issuingAuthority || '',
        formatDate(lic.issued),
        formatDate(lic.expiry),
      ], licColWidths);
    }
  } else {
    builder.drawText('No licenses recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }

  builder.drawSubsectionHeader('A3.3 Training Course');
  if (formData.trainingCourses && formData.trainingCourses.length > 0) {
    const trainColWidths = [CONTENT_WIDTH * 0.24, CONTENT_WIDTH * 0.08, CONTENT_WIDTH * 0.10, CONTENT_WIDTH * 0.12, CONTENT_WIDTH * 0.18, CONTENT_WIDTH * 0.14, CONTENT_WIDTH * 0.14];
    builder.drawTableHeader(['Training/Course', 'Abbr', 'Requirement', 'Certificate No', 'Issuing Authority', 'Issued', 'Expiry'], trainColWidths);
    for (const course of formData.trainingCourses) {
      builder.drawTableRow([
        course.trainingCourse || '',
        course.abbr || '',
        course.requirement || '',
        course.certificateNo || '',
        course.issuingAuthority || '',
        formatDate(course.issued),
        formatDate(course.expiry),
      ], trainColWidths);
    }
  } else {
    builder.drawText('No training courses recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }

  builder.drawPartHeader('A4 — Sea Service');
  builder.drawSubsectionHeader('A4.1 Details of Sea Service');
  if (formData.seaService && formData.seaService.length > 0) {
    const seaColWidths = [
      CONTENT_WIDTH * 0.12,
      CONTENT_WIDTH * 0.09,
      CONTENT_WIDTH * 0.11,
      CONTENT_WIDTH * 0.09,
      CONTENT_WIDTH * 0.11,
      CONTENT_WIDTH * 0.12,
      CONTENT_WIDTH * 0.08,
      CONTENT_WIDTH * 0.10,
      CONTENT_WIDTH * 0.10,
      CONTENT_WIDTH * 0.08,
    ];
    builder.drawTableHeader(['Vessel Name', 'IMO Number', 'Vessel Type', 'Deadweight', 'Engine Type/Power', 'Owner/Operator', 'Rank', 'From', 'To', 'Period(M)'], seaColWidths);
    for (const service of formData.seaService) {
      builder.drawTableRow([
        service.vesselName || '',
        (service as any).imoNumber || '',
        service.vesselType || '',
        service.deadweight || '',
        service.engineTypePower || '',
        service.ownerOperator || '',
        service.rank || '',
        formatDate(service.from),
        formatDate(service.to),
        service.periodMonths || '',
      ], seaColWidths);
    }
  } else {
    builder.drawText('No sea service records', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }

  builder.drawPartHeader('A5 — Additional Information');
  builder.drawSubsectionHeader('A5.1 Details on Additional Information required');
  if (formData.additionalInfo && formData.additionalInfo.length > 0) {
    const addInfoColWidths = [CONTENT_WIDTH * 0.50, CONTENT_WIDTH * 0.50];
    builder.drawTableHeader(['Information', 'Response'], addInfoColWidths);
    for (const info of formData.additionalInfo) {
      builder.drawTableRow([
        info.information || '',
        info.response || '',
      ], addInfoColWidths);
    }
  } else {
    builder.drawText('No additional information', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }

  if (formData.screeningDate) {
    builder.moveDown(8);
    builder.checkPageBreak();
    builder.drawText(
      `Submitted for screening on: ${formatDate(formData.screeningDate)}`,
      MARGIN,
      8,
      'italic',
      LABEL_COLOR
    );
    builder.moveDown(LINE_HEIGHT);
  }
}

function drawPartB(builder: PDFBuilder, formData: FormData, visibleSections: number[]): void {
  if (!visibleSections.length) return;
  builder.drawSectionHeader('PART B - COMPANY PROCESSING');

  if (visibleSections.includes(1)) {
  builder.drawSubsectionHeader('B1. Initial Screening');
  builder.drawRadioQuestion('B1.1 Age meets Company Criteria for the Rank applied for?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b1AgeMeetsCriteria, true);
  builder.drawCommentsForQuestion(formData.b1Comments, 'b1-age');

  builder.drawRadioQuestion('B1.2 Experience meets Company Criteria for the Rank applied for?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b1RankMeetsCriteria, true);
  builder.drawCommentsForQuestion(formData.b1Comments, 'b1-rank');

  builder.drawRadioQuestion('B1.3 Certificates & Documents in order & valid as per Company Criteria?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b1CertificatesValid, true);
  builder.drawCommentsForQuestion(formData.b1Comments, 'b1-cert');

  builder.drawRadioQuestion('B1.4 Shortlisted (Initial Screening)?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }],
    formData.b1Shortlisted, false);
  builder.drawCommentsForQuestion(formData.b1Comments, 'b1-shortlist');

  builder.drawSubmissionInfo(formData.b1SubmittedBy, formData.b1SubmittedDate);

  }
  if (visibleSections.includes(2)) {
  builder.drawSubsectionHeader('B2. Reference Checks with Previous Employer');
  builder.drawRadioQuestion('B2.1 Reference checks completed?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b2ReferencesCompleted, true);
  builder.drawCommentsForQuestion(formData.b2Comments, 'b2-completed');

  builder.checkPageBreak(50);
  builder.drawText('References:', MARGIN, 9, 'bold');
  builder.moveDown(LINE_HEIGHT);
  if (formData.b2References && formData.b2References.length > 0) {
    const refColWidths = [CONTENT_WIDTH * 0.20, CONTENT_WIDTH * 0.40, CONTENT_WIDTH * 0.40];
    builder.drawTableHeader(['Date', 'Name/Designation', 'Contact Info'], refColWidths);
    for (const ref of formData.b2References) {
      builder.drawTableRow([formatDate(ref.date), ref.nameDesignation || '', ref.contactInfo || ''], refColWidths);
    }
  } else {
    builder.drawText('No references recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }
  builder.moveDown(LINE_HEIGHT);

  builder.drawRadioQuestion('B2.2 Reference checks results positive? If yes, record brief overview of verification in comment. If no state details.',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b2EmployerFeedback, true);
  builder.drawCommentsForQuestion(formData.b2Comments, 'b2-results');
  builder.drawSubmissionInfo(formData.b2SubmittedBy, formData.b2SubmittedDate);

  }
  if (visibleSections.includes(3)) {
  builder.drawSubsectionHeader('B3. Background Security Checks');
  builder.drawRadioQuestion('B3.1 Background security checks completed?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b3ChecksCompleted, true);
  builder.drawCommentsForQuestion(formData.b3Comments, 'b3-completed');

  builder.checkPageBreak(50);
  builder.drawText('Authorities Consulted:', MARGIN, 9, 'bold');
  builder.moveDown(LINE_HEIGHT);
  if (formData.b3Authorities && formData.b3Authorities.length > 0) {
    const authColWidths = [CONTENT_WIDTH * 0.30, CONTENT_WIDTH * 0.70];
    builder.drawTableHeader(['Date', 'Authority'], authColWidths);
    for (const auth of formData.b3Authorities) {
      builder.drawTableRow([formatDate(auth.date), auth.authority || ''], authColWidths);
    }
  } else {
    builder.drawText('No authorities recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }
  builder.moveDown(LINE_HEIGHT);

  builder.drawRadioQuestion('B3.2 Background Security checks results positive? If yes, record brief overview of verification. If no state details.',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b3Results, true);
  builder.drawCommentsForQuestion(formData.b3Comments, 'b3-results');
  builder.drawSubmissionInfo(formData.b3SubmittedBy, formData.b3SubmittedDate);

  }
  if (visibleSections.includes(4)) {
  builder.drawSubsectionHeader('B4. Authentication of Certificates & Documents');
  builder.drawRadioQuestion('B4.1 Certificates & Documents Authenticated?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b4CertificatesAuthenticated, true);
  builder.drawCommentsForQuestion(formData.b4Comments, 'b4-authenticated');

  builder.checkPageBreak(50);
  builder.drawText('Certificates Authenticated:', MARGIN, 9, 'bold');
  builder.moveDown(LINE_HEIGHT);
  if (formData.b4Certs && formData.b4Certs.length > 0) {
    const certColWidths = [CONTENT_WIDTH * 0.20, CONTENT_WIDTH * 0.40, CONTENT_WIDTH * 0.40];
    builder.drawTableHeader(['Date', 'Certificate', 'Issuing Authority'], certColWidths);
    for (const cert of formData.b4Certs) {
      builder.drawTableRow([formatDate(cert.date), cert.certificate || '', cert.authority || ''], certColWidths);
    }
  } else {
    builder.drawText('No certificates recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }
  builder.moveDown(LINE_HEIGHT);

  builder.drawRadioQuestion('B4.2 Authentication checks results positive? If yes, record brief overview of verification in comment. If no state details.',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b4Results, true);
  builder.drawCommentsForQuestion(formData.b4Comments, 'b4-results');
  builder.drawSubmissionInfo(formData.b4SubmittedBy, formData.b4SubmittedDate);

  }
  if (visibleSections.includes(5)) {
  builder.drawSubsectionHeader('B5. CES / Language Test Results');
  builder.drawRadioQuestion('B5.1 Applicable CES / Language Tests completed?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b5TestsCompleted, true);
  builder.drawCommentsForQuestion(formData.b5Comments, 'b5-completed');

  builder.checkPageBreak(50);
  builder.drawText('Test Results:', MARGIN, 9, 'bold');
  builder.moveDown(LINE_HEIGHT);
  if (formData.b5Tests && formData.b5Tests.length > 0) {
    const testColWidths = [CONTENT_WIDTH * 0.20, CONTENT_WIDTH * 0.35, CONTENT_WIDTH * 0.15, CONTENT_WIDTH * 0.30];
    builder.drawTableHeader(['Date', 'Subject', 'Score', 'Result'], testColWidths);
    for (const test of formData.b5Tests) {
      builder.drawTableRow([formatDate(test.date), test.subject || '', test.score || '', test.result || ''], testColWidths);
    }
  } else {
    builder.drawText('No test results recorded', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }
  builder.drawSubmissionInfo(formData.b5SubmittedBy, formData.b5SubmittedDate);

  }
  if (visibleSections.includes(6)) {
  builder.drawSubsectionHeader('B6. Interview(s)');
  builder.drawRadioQuestion('B6.1 Interview completed?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'NA', value: 'na' }],
    formData.b6InterviewCompleted, true);
  builder.drawCommentsForQuestion(formData.b6Comments, 'b6-completed');

  builder.checkPageBreak(50);
  builder.drawText('Interview Records:', MARGIN, 9, 'bold');
  builder.moveDown(LINE_HEIGHT);
  if (formData.b6Interviews && formData.b6Interviews.length > 0) {
    const intColWidths = [CONTENT_WIDTH * 0.12, CONTENT_WIDTH * 0.22, CONTENT_WIDTH * 0.18, CONTENT_WIDTH * 0.15, CONTENT_WIDTH * 0.33];
    builder.drawTableHeader(['Date', 'Interviewer', 'Status', 'Result', 'Comments'], intColWidths);
    for (const interview of formData.b6Interviews) {
      builder.drawTableRow([
        formatDate(interview.date),
        interview.interviewer || '',
        interview.status || '',
        interview.result || '',
        interview.comments || '',
      ], intColWidths);
    }
  } else {
    builder.drawText('No interview records', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }
  builder.drawSubmissionInfo(formData.b6SubmittedBy, formData.b6SubmittedDate);

  }
  if (visibleSections.includes(7)) {
  builder.drawSubsectionHeader('B7. Training Needs Identified');
  if (formData.b7TrainingNeeds && formData.b7TrainingNeeds.length > 0) {
    const trainColWidths = [CONTENT_WIDTH * 0.21, CONTENT_WIDTH * 0.16, CONTENT_WIDTH * 0.13, CONTENT_WIDTH * 0.13, CONTENT_WIDTH * 0.13, CONTENT_WIDTH * 0.24];
    builder.drawTableHeader(['Training', 'Identified By', 'Category', 'Status', 'Due Date', 'Comments'], trainColWidths);
    for (const need of formData.b7TrainingNeeds) {
      builder.drawTableRow([
        need.training || '',
        need.identifiedBy || '',
        need.category || '',
        need.status || '',
        formatDate(need.dueDate),
        need.comments || '',
      ], trainColWidths);
    }
  } else {
    builder.drawText('No training needs identified', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }
  builder.drawSubmissionInfo(formData.b7SubmittedBy, formData.b7SubmittedDate);

  }
  if (visibleSections.includes(8)) {
  builder.drawSubsectionHeader('B8. Short Listing');
  builder.drawRadioQuestion('B8.1 Shortlisted for approval?',
    [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }],
    formData.b8Shortlisted, false);
  builder.drawCommentsForQuestion(formData.b8Comments, 'b8-shortlisted');
  builder.drawSubmissionInfo(formData.b8SubmittedBy, formData.b8SubmittedDate);

  if (formData.approvalSubmittedBy) {
    builder.moveDown(10);
    builder.checkPageBreak(40);
    builder.drawText('Submit for Approval', MARGIN, 10, 'bold', PRIMARY_COLOR);
    builder.moveDown(LINE_HEIGHT);
    builder.drawText(`Submitted by: ${displayValue(formData.approvalSubmittedBy)}${formData.approvalSubmittedDate ? ` on ${formatDate(formData.approvalSubmittedDate)}` : ''}`, MARGIN, 9, 'normal');
    builder.moveDown(LINE_HEIGHT);
    if (formData.selectedApproversForSubmission && formData.selectedApproversForSubmission.length > 0) {
      builder.drawText(`Selected Approvers: ${formData.selectedApproversForSubmission.join(', ')}`, MARGIN, 9, 'normal');
      builder.moveDown(LINE_HEIGHT);
    }
  }
}

  }
function drawPartC(builder: PDFBuilder, formData: FormData,visiblePartC:number[]): void {
  builder.drawSectionHeader('PART C - APPROVAL');

  if(visiblePartC.includes(1)){
  builder.drawSubsectionHeader('C.1 Approval');
  builder.drawText('C1.1 Approved?', MARGIN, 9, 'normal');
  builder.moveDown(LINE_HEIGHT + 2);
  if (formData.c1Approvers && formData.c1Approvers.length > 0) {
    const c1ColWidths = [CONTENT_WIDTH * 0.12, CONTENT_WIDTH * 0.22, CONTENT_WIDTH * 0.18, CONTENT_WIDTH * 0.15, CONTENT_WIDTH * 0.33];
    builder.drawTableHeader(['Date', 'Approver', 'Status', 'Approval', 'Comments'], c1ColWidths);
    for (const approver of formData.c1Approvers) {
      builder.drawTableRow([
        formatDate(approver.date),
        approver.approver || '',
        approver.status || '',
        approver.approval || '',
        approver.comments || '',
      ], c1ColWidths);
    }
  } else {
    builder.drawText('No approvers assigned', MARGIN + 10, 8, 'italic', LABEL_COLOR);
    builder.moveDown(LINE_HEIGHT);
  }
  builder.moveDown(LINE_HEIGHT);

  }
  if(visiblePartC.includes(2)){
  builder.drawSubsectionHeader('C2. Suitable for');
  builder.drawText('C2.1 Vessel type(s):', MARGIN, 9, 'normal');
  builder.moveDown(LINE_HEIGHT);
  builder.drawText(formData.c2VesselTypes && formData.c2VesselTypes.length > 0 ? formData.c2VesselTypes.join(', ') : '-', MARGIN + 10, 9, 'normal');
  builder.moveDown(LINE_HEIGHT);
  
  builder.drawText('C2.2 Vessel Class/ Fleet:', MARGIN, 9, 'normal');
  builder.moveDown(LINE_HEIGHT);
  builder.drawText(formData.c2FleetGroups && formData.c2FleetGroups.length > 0 ? formData.c2FleetGroups.join(', ') : '-', MARGIN + 10, 9, 'normal');
  builder.moveDown(LINE_HEIGHT);

  }
  if(visiblePartC.includes(3)){
  builder.drawSubsectionHeader('C3 Recruited & Assigned to');
  builder.checkPageBreak(40);
  builder.drawText('C3.1 Recruitment confirmed:', MARGIN, 9, 'normal');
  let x = MARGIN + 150;
  const recruitmentOptions = [{ label: 'Yes', value: 'Yes' }, { label: 'Waitlist', value: 'Waitlist' }, { label: 'Rejected', value: 'Rejected' }];
  for (const opt of recruitmentOptions) {
    const isSelected = formData.c3RecruitmentStatus === opt.value;
    x = builder.drawRadioButton(x, builder.getY() + 3, isSelected);
    builder.drawTextAt(opt.label, x, builder.getY(), 8, 'normal');
    x += 60;
  }
  builder.moveDown(LINE_HEIGHT + 5);
  
  builder.drawText('C3.2 Vessel, Vessel Class/ Fleet:', MARGIN, 9, 'normal');
  builder.moveDown(LINE_HEIGHT);
  if (formData.c3AssignedGroups && formData.c3AssignedGroups.length > 0) {
    builder.drawText(formData.c3AssignedGroups.join(', '), MARGIN + 10, 9, 'normal');
    builder.moveDown(LINE_HEIGHT);
  } else {
    builder.drawText('-', MARGIN + 10, 9, 'normal');
    builder.moveDown(LINE_HEIGHT);
  }

  builder.drawText(`C3.3 Date${({ Yes: ' of Recruitment', Waitlist: ' of Waitlisting', Rejected: ' of Rejection' } as Record<string, string>)[formData.c3RecruitmentStatus] || ''}:`, MARGIN, 9, 'normal');
  builder.drawTextAt(displayValue(formData.c3RecruitmentDate ? formatDate(formData.c3RecruitmentDate) : ''), MARGIN + 150, builder.getY(), 9, 'normal');
  builder.moveDown(LINE_HEIGHT);
  
  builder.drawSubmissionInfo(formData.c3SubmittedBy, formData.c3SubmittedDate);
  }
}
