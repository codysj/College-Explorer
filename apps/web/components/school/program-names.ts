/*
 * Federal program titles are written for administrators. These are the common ones a student would
 * not recognize at a glance, by four-digit code. Every other title is shown nearly as published.
 */
const PLAIN: Record<string, string> = {
  "0101": "Agricultural Business", "0301": "Environmental Science", "0502": "Ethnic and Gender Studies",
  "0901": "Communication and Media", "0907": "Radio, TV, and Digital Media", "0909": "Public Relations and Advertising",
  "1101": "Computer Science", "1104": "Information Science", "1108": "Software and Media Applications",
  "1110": "Information Technology Administration", "1310": "Special Education",
  "1312": "Teaching: Elementary and Other Levels", "1313": "Teaching: Math, Music, and Other Subjects",
  "1405": "Biomedical Engineering", "1410": "Electrical Engineering", "1414": "Environmental Engineering",
  "1503": "Electronic Engineering Technology", "1506": "Industrial Production Technology",
  "1508": "Mechanical Engineering Technology", "1601": "Linguistics and Comparative Language",
  "1603": "East Asian Languages", "1604": "Russian and Other Slavic Languages", "1605": "German and Other Germanic Languages",
  "1609": "Spanish, French, and Other Romance Languages", "1612": "Classics", "1905": "Food and Nutrition",
  "1907": "Human Development and Family Studies", "2200": "Legal Studies", "2301": "English", "2313": "Writing",
  "2401": "Liberal Arts and General Studies", "2602": "Biochemistry and Molecular Biology",
  "2605": "Microbiology and Immunology", "2609": "Physiology", "2613": "Ecology and Evolution", "2615": "Neuroscience",
  "3000": "Interdisciplinary Studies", "3020": "Global Studies", "3099": "Other Interdisciplinary Studies",
  "3105": "Kinesiology and Sports", "3906": "Theology and Ministry", "3907": "Pastoral Counseling and Ministry",
  "4006": "Geology and Earth Science", "4227": "Research Psychology", "4301": "Criminal Justice",
  "4509": "International Relations", "4510": "Political Science", "5005": "Theater", "5006": "Film and Photography",
  "5010": "Arts Management", "5100": "Health Sciences", "5102": "Speech and Hearing Sciences", "5107": "Health Administration",
  "5109": "Medical Imaging, Respiratory Care, and Similar", "5110": "Medical Laboratory Science",
  "5111": "Pre-Med and Other Health Preparation", "5115": "Mental and Social Health Services", "5123": "Rehabilitation and Therapy",
  "5131": "Nutrition and Dietetics", "5138": "Nursing", "5199": "Other Health Professions", "5202": "Business Administration",
  "5203": "Accounting", "5206": "Business Economics", "5207": "Entrepreneurship", "5208": "Finance",
  "5209": "Hospitality Management", "5210": "Human Resources", "5212": "Management Information Systems",
  "5213": "Business Analytics and Management Science",
};

export const programName = ({ cip4, title }: { cip4: string; title: string }) => PLAIN[cip4] ?? title.replace(/, General$/, "").replace(/^(.+), Other$/, "Other $1").replaceAll("/", " / ");
