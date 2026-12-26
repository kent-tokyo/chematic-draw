------------------------------ MODULE Recovery ------------------------------
(* The browser's automatic recovery copies: web/src/lib/documentHost.ts and
   web/src/components/useBrowserRecovery.ts.

   A "work" is the unsaved document of one tab. A tab writes it to storage,
   can save it, can close or crash at any point, and a newly opened tab is
   offered what is in storage.

     PerTab = TRUE    each tab writes and clears a slot of its own, and only
                      the slots of closed tabs are offered
     PerTab = FALSE   one slot shared by every tab (versions up to 2.31)

   A restored copy is first written to the new tab's own slot and only then
   removed from the old one. *)
EXTENDS Naturals

CONSTANTS Tabs, PerTab

None == 0
Slots == IF PerTab THEN Tabs ELSE {None}
Slot(t) == IF PerTab THEN t ELSE None

VARIABLES status,  \* "unused" | "new" (deciding) | "adopting" | "ready" | "closed"
          doc,     \* the unsaved work shown in the tab
          store,   \* the work held in each slot
          from,    \* the slot an adopting tab still has to remove
          owed     \* work that was backed up and not yet saved or discarded

vars == <<status, doc, store, from, owed>>

Init == /\ status = [t \in Tabs |-> "unused"]
        /\ doc = [t \in Tabs |-> None]
        /\ store = [s \in Slots |-> None]
        /\ from = [t \in Tabs |-> None]
        /\ owed = {}

Open(t) == /\ status[t] = "unused"
           /\ status' = [status EXCEPT ![t] = "new"]
           /\ UNCHANGED <<doc, store, from, owed>>

Offered(s) == store[s] # None /\ (PerTab => status[s] = "closed")

NothingToOffer(t) ==
  /\ status[t] = "new" /\ \A s \in Slots : ~Offered(s)
  /\ status' = [status EXCEPT ![t] = "ready"]
  /\ UNCHANGED <<doc, store, from, owed>>

Restore(t, s) ==
  /\ status[t] = "new" /\ Offered(s)
  /\ doc' = [doc EXCEPT ![t] = store[s]]
  /\ IF PerTab
     THEN /\ status' = [status EXCEPT ![t] = "adopting"]
          /\ from' = [from EXCEPT ![t] = s]
     ELSE /\ status' = [status EXCEPT ![t] = "ready"]
          /\ UNCHANGED from
  /\ UNCHANGED <<store, owed>>

(* Write the own copy, then (next step) remove the old one. *)
Adopt(t) ==
  /\ status[t] = "adopting" /\ store[t] # doc[t]
  /\ store' = [store EXCEPT ![t] = doc[t]]
  /\ owed' = owed \cup {doc[t]}
  /\ UNCHANGED <<status, doc, from>>

RemoveOld(t) ==
  /\ status[t] = "adopting" /\ store[t] = doc[t]
  /\ store' = [store EXCEPT ![from[t]] = None]
  /\ status' = [status EXCEPT ![t] = "ready"]
  /\ from' = [from EXCEPT ![t] = None]
  /\ UNCHANGED <<doc, owed>>

(* The user declines the offered copy: that work is given up. *)
Discard(t, s) ==
  /\ status[t] = "new" /\ Offered(s)
  /\ store' = [store EXCEPT ![s] = None]
  /\ owed' = owed \ {store[s]}
  /\ status' = [status EXCEPT ![t] = "ready"]
  /\ UNCHANGED <<doc, from>>

Edit(t) == /\ status[t] = "ready" /\ doc[t] = None
           /\ doc' = [doc EXCEPT ![t] = t]
           /\ UNCHANGED <<status, store, from, owed>>

WriteCopy(t) ==
  /\ status[t] = "ready" /\ doc[t] # None
  /\ store' = [store EXCEPT ![Slot(t)] = doc[t]]
  /\ owed' = owed \cup {doc[t]}
  /\ UNCHANGED <<status, doc, from>>

Save(t) == /\ status[t] = "ready" /\ doc[t] # None
           /\ owed' = owed \ {doc[t]}
           /\ doc' = [doc EXCEPT ![t] = None]
           /\ UNCHANGED <<status, store, from>>

(* A tab without unsaved changes clears its copy whenever the view changes. *)
ClearClean(t) ==
  /\ status[t] = "ready" /\ doc[t] = None
  /\ store' = [store EXCEPT ![Slot(t)] = None]
  /\ UNCHANGED <<status, doc, from, owed>>

Close(t) == /\ status[t] \in {"new", "adopting", "ready"}
            /\ status' = [status EXCEPT ![t] = "closed"]
            /\ doc' = [doc EXCEPT ![t] = None]
            /\ from' = [from EXCEPT ![t] = None]
            /\ UNCHANGED <<store, owed>>

Next == \E t \in Tabs :
  \/ Open(t) \/ NothingToOffer(t) \/ Adopt(t) \/ RemoveOld(t)
  \/ Edit(t) \/ WriteCopy(t) \/ Save(t) \/ ClearClean(t) \/ Close(t)
  \/ \E s \in Slots : Restore(t, s) \/ Discard(t, s)

Spec == Init /\ [][Next]_vars

(* Work that was backed up stays in storage until the user saves or
   discards it. *)
NoLostWork == \A w \in owed : \E s \in Slots : store[s] = w

=============================================================================
