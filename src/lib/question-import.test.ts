import { describe, expect, it } from "vitest";
import { parseExamFromText, parseQuestionsFromText } from "./question-import";

describe("parseQuestionsFromText", () => {
  it("parses options on separate lines with an answer key at the end", () => {
    const r = parseQuestionsFromText(`TEST 1
1. 2x + 3 = 11 tənliyinin kökünü tapın.
A) 2
B) 4
C) 6
D) 8
2. Kvadratın tərəfi 5 olarsa, sahəsi nəyə bərabərdir?
A) 10 B) 20 C) 25 D) 30
3) Hansı ədəd sadədir?
A. 9  B. 15  C. 17  D. 21  E. 25

Cavablar: 1-B 2-C 3-C`);
    expect(r.questions).toHaveLength(3);
    expect(r.questions[0]).toMatchObject({ no: 1, text: "2x + 3 = 11 tənliyinin kökünü tapın.", options: ["2", "4", "6", "8"], correct: 1 });
    expect(r.questions[1]).toMatchObject({ options: ["10", "20", "25", "30"], correct: 2 });
    expect(r.questions[2]).toMatchObject({ options: ["9", "15", "17", "21", "25"], correct: 2 });
    expect(r.notes).toEqual([]);
  });

  it("keeps numbers inside a question and multi-line stems", () => {
    const r = parseQuestionsFromText(`1. Bir ədədin 3 mislinə 5 əlavə etsək
2 alarıq. Ədəd neçədir?
A) 1 B) 2 C) 3 D) 4
2. İkinci sual
A) a B) b
Cavab: B`);
    expect(r.questions).toHaveLength(2);
    expect(r.questions[0].text).toBe("Bir ədədin 3 mislinə 5 əlavə etsək 2 alarıq. Ədəd neçədir?");
    expect(r.questions[1].correct).toBe(1);
  });

  it("reads inline answers and a headless trailing key", () => {
    const r = parseQuestionsFromText(`1. Sual bir?
A) x B) y C) z
Düzgün cavab: C
2. Sual iki?
A) x B) y C) z
1-C 2-A`);
    expect(r.questions.map((q) => q.correct)).toEqual([2, 0]);
  });

  it("flags missing key and missing options", () => {
    const r = parseQuestionsFromText(`1. Yalnız mətn
2. Variantlı
A) 1 B) 2`);
    expect(r.questions[0].options).toEqual([]);
    expect(r.questions[1].correct).toBeNull();
    expect(r.notes.length).toBeGreaterThan(1);
  });

  it("returns a note when nothing is found", () => {
    const r = parseQuestionsFromText("salam dünya");
    expect(r.questions).toEqual([]);
    expect(r.notes[0]).toMatch(/Sual tapılmadı/);
  });
});

describe("parseExamFromText", () => {
  it("groups questions under a reading-text heading, with a title and declared range", () => {
    const r = parseExamFromText(`Mətni oxuyun və 1-2-ci sualları cavablandırın. (Lake Goygol)
Göygöl Azərbaycanın ən gözəl göllərindən biridir.
Güclü zəlzələdən sonra yaranıb.
1. Mətn nədən bəhs edir?
A) Göygöl B) Bakı C) Xəzər
2. Göl necə yaranıb?
A) Zəlzələdən B) Yağışdan C) Çaydan

Cavablar: 1-A 2-A`);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ kind: "text", title: "Lake Goygol", declaredRange: [1, 2] });
    expect(r.groups[0].body).toBe("Göygöl Azərbaycanın ən gözəl göllərindən biridir.\nGüclü zəlzələdən sonra yaranıb.");
    expect(r.questions).toHaveLength(2);
    expect(r.questions.every((q) => q.groupKey === r.groups[0].key)).toBe(true);
    expect(r.notes).toEqual([]);
  });

  it("keeps a listening group's text as a hidden transcript and flags it", () => {
    const r = parseExamFromText(`Mətni dinləyin və 1-1-ci sualları cavablandırın. (Dialogue)
Hello, how are you today?
I am fine, thank you.
1. Speaker is...
A) sad B) fine C) angry
Cavab: B`);
    expect(r.groups[0]).toMatchObject({ kind: "listening", title: "Dialogue" });
    expect(r.groups[0].body).toBe("Hello, how are you today?\nI am fine, thank you.");
    expect(r.notes.some((n) => n.includes("gizli transkript"))).toBe(true);
  });

  it("leaves a question before any heading ungrouped", () => {
    const r = parseExamFromText(`1. Tək sual
A) x B) y
Cavab: A
Mətni oxuyun və 2-2-ci sualları cavablandırın.
Mətn parçası.
2. Mətnlə bağlı sual
A) x B) y
Cavab: B`);
    expect(r.questions[0].groupKey).toBeNull();
    expect(r.questions[1].groupKey).toBe(r.groups[0].key);
  });

  it("flags a mismatch between the declared range and the questions actually found", () => {
    const r = parseExamFromText(`Mətni oxuyun və 1-4-cü sualları cavablandırın.
Qısa mətn.
1. Sual
A) x B) y
Cavab: A`);
    expect(r.notes.some((n) => n.includes("1–4") && n.includes("4 sual") && n.includes("1 sual tapıldı"))).toBe(true);
  });
});
