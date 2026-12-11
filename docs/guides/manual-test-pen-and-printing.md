# Manual test: pen writing on a tablet and direct printing

Open the app at http://127.0.0.1:3001 (never localhost). Dev logins: `docs/guides/dev-accounts.md`.

## A. Pen on a tablet (real pen)

| #   | Do                                                                                  | You should see                                                                                                                  |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Doctor opens a started consultation, taps **Pen** in the Notes header               | The toggle shows Pen selected. Empty blocks say "Tap to write with the pen" (dashed).                                           |
| A2  | Tap **Symptoms**                                                                    | The writing page opens in place: title, patient line, the "Reception noted" strip, ruled lines, Undo, Clear page, Cancel, Save. |
| A3  | Write with the pen, rest your palm on the screen                                    | Only the pen draws. The palm and a finger draw nothing.                                                                         |
| A4  | Drag the page with a finger                                                         | The page scrolls. Write near the bottom: more lines appear.                                                                     |
| A5  | Undo, then Clear page                                                               | The last stroke goes, then all strokes.                                                                                         |
| A6  | Cancel after writing                                                                | A question "Leave without saving?". Keep writing returns.                                                                       |
| A7  | Write again and **Save**                                                            | Back on the consultation: the handwriting shows with "Converting…", then "Converted text, you can edit".                        |
| A8  | Edit the converted text. Press **Write again**                                      | The page reopens with the same strokes.                                                                                         |
| A9  | Type Advice, write Diagnosis by pen, **Complete consultation**, Complete            | All blocks keep their own look; the card shows "Completed · locked". Long text wraps inside each block.                         |
| A10 | Settings, OPD rules: switch off **Convert pen writing to text**, write a block      | The block says conversion is off; the writing is saved; type the text. **Convert again** appears after a failure.               |
| A11 | On a computer: switch on **Allow mouse writing on computers**, write with the mouse | The mouse draws only now.                                                                                                       |

## B. Direct printing (no page opens)

| #   | Do                                                                               | You should see                                                                                                                                                                                                                                                            |
| --- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Patients, open a patient, **Bills** tab, press **Print**                         | The browser print window opens. No new page opens.                                                                                                                                                                                                                        |
| B2  | **Visits** tab, **Receipt**                                                      | Same: print window only.                                                                                                                                                                                                                                                  |
| B3  | Completed consultation: **Print prescription**                                   | A5: "Rx" on its own row, the medicines as a table below it, Instructions, signature. No diagnosis or advice.                                                                                                                                                              |
| B4  | **Print patient report**                                                         | A5: header, doctor and patient once; Vitals, Symptoms, Diagnosis (handwriting printed as written), Lab tests, Medicines table, Advice, Follow-up. Empty sections are missing with no gap. A very long note continues on page 2 with the signature after the last section. |
| B5  | Sign out in another tab, press Print again                                       | A small message under the button; no page opens.                                                                                                                                                                                                                          |
| B6  | Try the old addresses `/app/opd/visits/<id>/receipt`, `/prescription`, `/report` | Not found.                                                                                                                                                                                                                                                                |

Print values: to show the hospital address, contact and footer on the prescription and report, add print values with the codes `header_address`, `header_contact` and `footer_note` (Settings, Print values).
