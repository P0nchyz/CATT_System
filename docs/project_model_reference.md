# Project Proposal and Execution Model: Reference

Consolidated model for the project proposal lifecycle and the execution stages (P-1, P-2, P-R). Written for documentation, with an eventual relational database in mind.

## 1. Core ideas

- **The proposal is the idea, and it is a group-level thing.** It is approved or rejected as a whole. Directors never fail just one member.
- **Execution is judged per student.** One student failing does not affect the others.
- **The stage is a property of the proposal.** Members can never be at different stages, so the proposal machine carries the execution stages.
- **Execution content lives in a StageExecution**, which works like a Google Classroom class: professors, deliverables, meetings, submissions and a gradebook.
- **Student track, results, expiry and closure are derived, not stored.**

## 2. Proposal state machine

One instance per proposal. It covers approval, postponement, class assignment and the execution stages.

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> FormatCheck: submit [before deadline, same track, members have no other active proposal]
    FormatCheck --> Draft: rejected by academy
    FormatCheck --> AcademyApproved: approved (public ID assigned)
    AcademyApproved --> DirectorsAssigned
    DirectorsAssigned --> AwaitingStart: approved by directors (membership frozen)
    DirectorsAssigned --> Restructuring: rejected by directors
    Restructuring --> SentAfterRestructuring
    SentAfterRestructuring --> AwaitingStart: approved
    SentAfterRestructuring --> Canceled: rejected 2nd time
    AwaitingStart --> Postponed: postponement requested
    Postponed --> AwaitingStart: reactivation
    AwaitingStart --> ClassAssigned: academy assigns class
    ClassAssigned --> P1: group joins [track = Normal]
    ClassAssigned --> PR: group joins [track = Recovery]
    P1 --> ClassAssigned: finalized, at least one passed (P-2 class assigned)
    ClassAssigned --> P2: group joins P-2 class
    P1 --> Closed: finalized, all failed
    P2 --> Closed: finalized
    PR --> Closed: finalized
    Canceled --> [*]
    Closed --> [*]
```

### Transition notes

| Transition                        | Notes                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Draft → FormatCheck               | Guarded by the registration deadline. This is the only place the deadline applies.                           |
| FormatCheck → Draft               | Academy rejection. Unlimited retries until the deadline. No public ID exists yet, so the idea is not burned. |
| FormatCheck → AcademyApproved     | Assigns the unique public ID. From here the idea is burned for any member who does not end in a pass.        |
| DirectorsAssigned → Restructuring | First directors' rejection.                                                                                  |
| SentAfterRestructuring → Canceled | Second rejection. Applies to the whole group.                                                                |
| AwaitingStart → Postponed         | Only reachable before P-1. Applies to the whole proposal.                                                    |
| Postponed → AwaitingStart         | Reactivation. The class is then assigned in the semester of reactivation.                                    |
| AwaitingStart → ClassAssigned     | The academy assigns a class (StageExecution) with its professors.                                            |
| ClassAssigned → P1, P2, PR        | The whole group joins at once. Joining is what counts as starting the stage.                                 |
| P1 → ClassAssigned                | After the first finalization, if at least one member passed. The next class is P-2, and only passers join.   |
| P1 → Closed                       | Finalized and every member failed.                                                                           |

Postponement cannot happen after a class is assigned, so `ClassAssigned` has no exit other than joining.

## 3. Student-level view (derived)

There is no stored student trajectory. It follows from attempts.

```mermaid
stateDiagram-v2
    [*] --> NeedsProposal: track = Normal
    NeedsProposal --> ProposalInProgress: member of a submitted proposal
    ProposalInProgress --> NeedsProposal: Canceled or Draft past deadline
    ProposalInProgress --> P1: class joined, track = Normal
    ProposalInProgress --> PR: class joined, track = Recovery
    P1 --> NeedsProposal: fail
    P1 --> P2: pass
    P2 --> Passed: pass
    P2 --> NeedsProposal: fail, track = Recovery
    PR --> Passed: pass
    PR --> NeedsProposal: fail, track = Recovery
    Passed --> [*]
```

- A failed P-1 means the student redoes P-1 and P-2 with a new proposal.
- A failed P-2 or failed P-R means the student goes to P-R with a new proposal. Failing P-R can be repeated with another P-R.
- A new proposal always requires a new idea.

## 4. StageExecution state machine

One instance per class the academy creates.

```mermaid
stateDiagram-v2
    [*] --> Assigned: academy creates class and professors
    Assigned --> InProgress: group joins (attempts created)
    InProgress --> Finalized: all final grades entered
    Finalized --> Finalized: grade correction (academy only, audited)
```

- Results are decided only at the end. A student cannot be failed midway.
- The proposal machine reacts only to the **first** finalization. Later corrections never move the proposal backwards.
- `ends_at` is only when finalization becomes due. The guard for leaving the stage is finalization itself.

## 5. Entity model

```mermaid
erDiagram
    STUDENT ||--o{ PROPOSAL_MEMBER : "belongs to"
    PROPOSAL ||--|{ PROPOSAL_MEMBER : "has"
    PROPOSAL ||--o{ STAGE_EXECUTION : "runs"
    STAGE_EXECUTION ||--|{ ATTEMPT : "contains"
    STUDENT ||--o{ ATTEMPT : "undertakes"
    STAGE_EXECUTION ||--|{ EVALUATOR_ASSIGNMENT : "graded by"
    PROFESSOR ||--o{ EVALUATOR_ASSIGNMENT : "serves as"
    STAGE_EXECUTION ||--o{ DELIVERABLE : "publishes"
    EVALUATOR_ASSIGNMENT ||--o{ DELIVERABLE : "published by"
    DELIVERABLE ||--o| SUBMISSION : "answered by"
    STAGE_EXECUTION ||--o{ MEETING : "schedules"
    DELIVERABLE ||--o{ ATTACHMENT : "has materials"
    SUBMISSION ||--o{ ATTACHMENT : "has files"
    ATTEMPT ||--o{ DELIVERABLE_GRADE : "receives"
    DELIVERABLE ||--o{ DELIVERABLE_GRADE : "graded in"
    ATTEMPT ||--o{ GRADE_REVISION : "history"
```

### Entities and key fields

| Entity              | Key fields                                                                                        | Notes                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Proposal            | internal id, public_id (null until academy approval), title, state, submitted_at, closed_at       | Carries the proposal state machine.                                                    |
| ProposalMember      | proposal, student, joined_at, left_at                                                             | `left_at` can only be set before `AwaitingStart`.                                      |
| StageExecution      | stage (P1, P2, PR), semester, state, starts_at, ends_at, started_at, finalized_at, pass_threshold | Semester comes from the class the academy assigns. `pass_threshold` is a snapshot (6). |
| Attempt             | student, stage execution, final_grade                                                             | Created when the group joins. Result is derived.                                       |
| EvaluatorAssignment | stage execution, professor, role                                                                  | Unique to each execution. Assigned by the academy at creation.                         |
| Deliverable         | stage execution, published by (evaluator assignment), title, due_at, published_at                 | Published by a professor, as in Classroom.                                             |
| Submission          | deliverable, submitted_at                                                                         | One per deliverable, made by the group.                                                |
| Meeting             | stage execution, scheduled_at, location                                                           | Optional location or link.                                                             |
| Attachment          | parent (deliverable or submission), kind, file_ref                                                | Materials from professors and files from the group.                                    |
| DeliverableGrade    | attempt, deliverable, grade, comment, graded by                                                   | One row per student. Usually the same for everyone, editable per student.              |
| GradeRevision       | attempt, target, old_value, new_value, reason, changed_by, changed_at                             | Append-only. Only for changes after finalization.                                      |

### Design decisions

- **One StageExecution entity for P-1, P-2 and P-R.** They differ in values (professors, deliverables, dates), not structure. Stage-specific requirements are validation rules keyed on `stage`, or a template of deliverables copied at creation.
- **Grades are stored per student.** "Same for everyone" is a UI convenience: grade once, fan out to every member, then edit exceptions. The `comment` records reasons such as a member who did nothing.
- **The final grade is entered manually**, not computed. A weighted average can be shown to the professor as a suggestion.
- **Submissions are per group, grades are per student.**
- **Two identifiers per proposal.** An internal key exists from Draft, and the public ID is assigned at academy approval.

## 6. Derived rules

| Concept           | Rule                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Attempt result    | `final_grade >= pass_threshold` (6 on a 0 to 10 scale), defined only after finalization                                        |
| Student track     | Recovery if the latest finalized attempt is a failed P-2 or failed P-R. Otherwise Normal.                                      |
| Proposal track    | The shared track of its members                                                                                                |
| Expired           | `state = Draft` and the registration deadline has passed. Not a stored state.                                                  |
| Burned idea       | Any proposal with a public ID that did not end in a pass for that student                                                      |
| Active membership | Member of a non-terminal proposal with no failed attempt in it. Terminal means Canceled, Closed, or a Draft past the deadline. |
| Proposal Closed   | The last stage finalized, or the first stage finalized with everyone failed                                                    |

## 7. Invariants

1. All members of a proposal share the same derived track. Checked at submit and in the membership procedure.
2. A student has at most one active membership at any time.
3. Membership is editable only before `AwaitingStart`, through a separate procedure. It is frozen from approval on, including while Postponed.
4. After approval, the only way out of a proposal is to fail. There is no voluntary withdrawal.
5. Attempts are created only when the group joins a class, one per eligible member. For P-2, only members who passed P-1 join.
6. A Canceled proposal does not change any student's track.
7. A new proposal after a failure must be a new idea. The academy format check confirms the idea was not previously burned by any member, supported by showing their past proposals. This remains a human judgment.
8. Postponement is only possible from `AwaitingStart`, before P-1.

## 8. Grading and corrections

| Situation                                  | Rule                                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grade edit during `InProgress`             | Evaluators only. No revision log.                                                                                                                                                     |
| Grade correction after `Finalized`         | Academy only. Always logged in GradeRevision with a required reason.                                                                                                                  |
| Correction that does not flip pass or fail | Always allowed.                                                                                                                                                                       |
| Correction that flips pass or fail         | Allowed only if the proposal has not left the stage's exit transition and the student has no downstream activity. Otherwise it is rejected and handled as a manual academy exception. |

Result-flipping corrections by attempt:

| Corrected attempt | Flip        | Blocked when                                                                             |
| ----------------- | ----------- | ---------------------------------------------------------------------------------------- |
| P-1               | fail → pass | The group has joined a P-2 class, or the student is an active member of another proposal |
| P-1               | pass → fail | The group has joined a P-2 class                                                         |
| P-2 or P-R        | fail → pass | The student is an active member of another proposal                                      |
| P-2 or P-R        | pass → fail | Always blocked, since a pass ends the process                                            |

A correction that would turn "all failed" into "someone passed" after the proposal is Closed is also blocked, because the group never got a P-2 class.

## 9. Assumptions and open points

These are accepted as undefined or unknown in the current model:

- **P-2 semester.** Proposal and stages are assumed to run sequentially by semester. P-2 is assumed to be in the semester after P-1, but this is not fully known. The academy assigns the class, so the data model does not depend on it.
- **Postponement has no time limit.** A postponed proposal can stay Postponed indefinitely. Its members cannot join another proposal or leave it. If a limit is needed later, add a `Postponed → Closed` transition.
- **A group may never join an assigned class.** There is no time limit and no reassignment path. If the academy ever needs to release a class, add a `ClassAssigned → AwaitingStart` transition.
- **Manual exceptions.** Blocked grade corrections and any case outside these rules are handled by the academy outside the system. If they become frequent, design compensation rules.
- **Membership procedure.** Adding and removing members before approval is a separate procedure, out of scope here. It must enforce the same-track rule and the one-active-proposal rule.
- **Failed-P-1 student in the same semester.** Whether a student who failed P-1 may join a new proposal in the same semester is not defined, and is subject to the usual registration deadline.
