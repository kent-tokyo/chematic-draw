----------------------------- MODULE WorkerPool -----------------------------
(* web/src/renderer/lib/workerPool.ts as used by analysisWorkerClient.ts and
   queryWorkerClient.ts.

   A request takes an idle worker or creates one. A worker that answered goes
   back to the pool (up to MaxIdle); one that crashed, timed out or was
   aborted is terminated. Main-thread handlers run one at a time, so each
   action is atomic. A worker may crash at any time, also while idle; the
   main thread learns of it later.

     DiscardOnGiveUp = TRUE    as the code does
     DiscardOnGiveUp = FALSE   a mutant: hand a timed-out worker back *)
EXTENDS Naturals, FiniteSets

CONSTANTS Requests, Workers, MaxIdle, DiscardOnGiveUp

None == 0

VARIABLES req,     \* "waiting" | "running" | "done" | "failed"
          holder,  \* the worker serving each request
          state,   \* "unborn" | "busy" | "idle" | "terminated"
          broken,  \* the worker crashed
          job,     \* the request a worker is still computing
          answer   \* whose result each finished request received

vars == <<req, holder, state, broken, job, answer>>

Init == /\ req = [r \in Requests |-> "waiting"]
        /\ holder = [r \in Requests |-> None]
        /\ state = [w \in Workers |-> "unborn"]
        /\ broken = [w \in Workers |-> FALSE]
        /\ job = [w \in Workers |-> None]
        /\ answer = [r \in Requests |-> None]

Idle == {w \in Workers : state[w] = "idle"}

(* idle.pop() ?? create() *)
Take(w) == IF Idle # {} THEN w \in Idle ELSE state[w] = "unborn"

Start(r, w) ==
  /\ req[r] = "waiting" /\ Take(w)
  /\ req' = [req EXCEPT ![r] = "running"]
  /\ holder' = [holder EXCEPT ![r] = w]
  /\ state' = [state EXCEPT ![w] = "busy"]
  \* A worker still computing keeps its old job; this one waits behind it.
  /\ job' = [job EXCEPT ![w] = IF job[w] = None THEN r ELSE job[w]]
  /\ UNCHANGED <<broken, answer>>

GiveBack(w) ==
  state' = [state EXCEPT ![w] = IF Cardinality(Idle) < MaxIdle THEN "idle" ELSE "terminated"]

(* The reply carries an id; a reply to another request is ignored. *)
Reply(w) ==
  /\ state[w] # "terminated" /\ ~broken[w] /\ job[w] # None
  /\ LET r == job[w] IN
     IF req[r] = "running" /\ holder[r] = w
     THEN /\ req' = [req EXCEPT ![r] = "done"]
          /\ answer' = [answer EXCEPT ![r] = r]
          /\ job' = [job EXCEPT ![w] = None]
          /\ GiveBack(w)
          /\ UNCHANGED <<holder, broken>>
     ELSE \* stale: the worker moves on to the request it now holds
          LET next == {q \in Requests : req[q] = "running" /\ holder[q] = w} IN
          /\ job' = [job EXCEPT ![w] = IF next = {} THEN None ELSE CHOOSE q \in next : TRUE]
          /\ UNCHANGED <<req, holder, state, broken, answer>>

Crash(w) ==
  /\ state[w] \in {"busy", "idle"} /\ ~broken[w]
  /\ broken' = [broken EXCEPT ![w] = TRUE]
  /\ UNCHANGED <<req, holder, state, job, answer>>

(* onerror: of the request the worker serves, or of the idle pool. *)
ErrorEvent(w) ==
  /\ broken[w] /\ state[w] \in {"busy", "idle"}
  /\ state' = [state EXCEPT ![w] = "terminated"]
  /\ req' = [r \in Requests |->
       IF req[r] = "running" /\ holder[r] = w THEN "failed" ELSE req[r]]
  /\ job' = [job EXCEPT ![w] = None]
  /\ UNCHANGED <<holder, broken, answer>>

(* Timeout or abort. *)
GiveUp(r) ==
  /\ req[r] = "running"
  /\ req' = [req EXCEPT ![r] = "failed"]
  /\ LET w == holder[r] IN
     IF DiscardOnGiveUp
     THEN /\ state' = [state EXCEPT ![w] = "terminated"]
          /\ job' = [job EXCEPT ![w] = None]
     ELSE GiveBack(w) /\ UNCHANGED job
  /\ UNCHANGED <<holder, broken, answer>>

Next == \/ \E r \in Requests, w \in Workers : Start(r, w)
        \/ \E w \in Workers : Reply(w) \/ Crash(w) \/ ErrorEvent(w)
        \/ \E r \in Requests : GiveUp(r)

Spec == /\ Init /\ [][Next]_vars
        /\ \A r \in Requests : WF_vars(GiveUp(r))  \* every request has a timeout

(* One request per worker at a time. *)
NoSharing == \A w \in Workers :
  Cardinality({r \in Requests : req[r] = "running" /\ holder[r] = w}) <= 1
(* A waiting worker has nothing left to compute, so the next request is not
   queued behind an abandoned one. *)
IdleIsFree == \A w \in Idle : job[w] = None
PoolBounded == Cardinality(Idle) <= MaxIdle
OwnAnswer == \A r \in Requests : req[r] = "done" => answer[r] = r
AllSettle == \A r \in Requests : (req[r] = "running") ~> (req[r] \in {"done", "failed"})

=============================================================================
