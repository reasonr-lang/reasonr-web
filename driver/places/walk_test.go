package places

import (
	"encoding/json"
	"net/url"
	"testing"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
	"github.com/reasonr-lang/reasonr-engine/kind"
)

// TestSameParams: the screen data a walk waits for carries the screen's
// parameters, not the same screen opened before with others.
func TestSameParams(t *testing.T) {
	q := url.Values{}
	q.Set("memberId", `"m1"`)
	q.Set("_after", "x")
	for u, want := range map[string]bool{
		"/app/A/Organization.Members?memberId=m1": true,
		"/app/A/Organization.Members":             false,
		"/app/A/Organization.Members?memberId=m2": false,
	} {
		if got := sameParams(u, q); got != want {
			t.Errorf("%s: %v, want %v", u, got, want)
		}
	}
	n := url.Values{}
	n.Set("page", "2")
	if !sameParams("/app/A/S?page=2", n) {
		t.Error("a number parameter as the runtime writes it does not match")
	}
}

// TestRowKeyOf: a place whose target comes from the screen stands in the
// row its identifier argument names (a person's pin of an agent's row).
func TestRowKeyOf(t *testing.T) {
	s := &step{target: json.RawMessage(`"ann"`), args: map[string]json.RawMessage{"agentId": json.RawMessage(`"a1"`)}}
	fromData := &reasonr.UINode{Bind: &reasonr.UIBind{Target: &reasonr.UIArg{Name: "person", From: reasonr.UIFromData},
		Args: []reasonr.UIArg{{Name: "agentId", From: reasonr.UIFromRow, Field: "agentId"}}}}
	if got := string(rowKeyOf(s, fromData)); got != `"a1"` {
		t.Errorf("target from data: %s, want the agent's row", got)
	}
	fromRow := &reasonr.UINode{Bind: &reasonr.UIBind{Target: &reasonr.UIArg{Name: "agent", From: reasonr.UIFromRow}}}
	if got := string(rowKeyOf(s, fromRow)); got != `"ann"` {
		t.Errorf("target from the row: %s, want the target", got)
	}
	// A record created from a row (no target: the engine issues the new
	// id) stands in the row its identifier argument names.
	created := &reasonr.UINode{Bind: &reasonr.UIBind{Args: []reasonr.UIArg{{Name: "agentId", From: reasonr.UIFromRow, Field: "agentId"}}}}
	if got := string(rowKeyOf(s, created)); got != `"a1"` {
		t.Errorf("a record created from a row: %s, want the row's", got)
	}
}

type noAfter struct{ kind.TestAPI }

func (noAfter) After() string { return "" }

// TestParamsArgFirst: a record made on another record's screen opens the
// screen of the argument that names it, not of the new record.
func TestParamsArgFirst(t *testing.T) {
	d := &Driver{h: noAfter{}}
	s := &step{ti: &reasonr.TypeInfo{Name: "Conversations.Conversation"}, target: json.RawMessage(`"new"`),
		args: map[string]json.RawMessage{"conversationId": json.RawMessage(`"chat"`)}}
	c := cand{screen: &reasonr.UIScreen{Params: []reasonr.UIParam{{Name: "conversationId", Type: "Conversations.Conversation.Id"}}}, node: &reasonr.UINode{Bind: &reasonr.UIBind{}}}
	q, full := d.params(s, c)
	if !full || q.Get("conversationId") != `"chat"` {
		t.Fatalf("params: %v %v", q, full)
	}
}

// TestCouldByRow: a command place in a row of a screen whose parameters
// the step does not give is still a place the step may take — a rerun
// walks to it by the row — so an uncovered one gets its rerun.
func TestCouldByRow(t *testing.T) {
	d := &Driver{h: noAfter{}, r: &Runner{}}
	s := &step{ti: &reasonr.TypeInfo{Name: "Conversations.Share"}, target: json.RawMessage(`"share"`), args: map[string]json.RawMessage{}}
	chat := &reasonr.UIScreen{Name: "Chat", Params: []reasonr.UIParam{{Name: "conversationId", Type: "Conversations.Conversation.Id"}}}
	inRow := cand{app: &reasonr.UIApp{Name: "AgenticOS"}, screen: chat, place: reasonr.UIPlace{Name: "AgenticOS.Chat:Share.Revoke", Screen: "Chat", Command: true},
		node: &reasonr.UINode{Bind: &reasonr.UIBind{Target: &reasonr.UIArg{Name: "share", From: reasonr.UIFromRow, Node: 7}}}}
	noRow := cand{app: &reasonr.UIApp{Name: "AgenticOS"}, screen: chat, place: reasonr.UIPlace{Name: "AgenticOS.Chat:Share.Other", Screen: "Chat", Command: true},
		node: &reasonr.UINode{Bind: &reasonr.UIBind{}}}
	if got := d.could(s, []cand{inRow, noRow}); len(got) != 1 || got[0] != "AgenticOS.Chat:Share.Revoke" {
		t.Fatalf("could: %v", got)
	}
}

func TestEdgeTo(t *testing.T) {
	if got := edgeTo("AgenticOS.Chat → Chat (open, Conversation.Tasks)"); got != "AgenticOS.Chat" {
		t.Errorf("edgeTo: %q", got)
	}
	if got := edgeTo("arrived:Chat"); got != "" {
		t.Errorf("edgeTo of a screen: %q", got)
	}
}

func TestOtherApp(t *testing.T) {
	edges := map[string]bool{"Embed.Chat → Chat (open, Conversation.Tasks)": true, "Embed → Chats (menu, Chats)": true}
	if got := otherApp("AgenticOS.Chat → Chat (open, Conversation.Tasks)", edges); got != "Embed.Chat → Chat (open, Conversation.Tasks)" {
		t.Errorf("otherApp: %q", got)
	}
	if got := otherApp("AgenticOS.Chat → Run (open, Run.Of)", edges); got != "" {
		t.Errorf("otherApp of an edge no app has: %q", got)
	}
}

func TestEdgeApp(t *testing.T) {
	for edge, want := range map[string]string{"AgenticOS.Chat → Chat (open, Conversation.Tasks)": "AgenticOS", "Embed → Chats (menu, Chats)": "Embed"} {
		if got := edgeApp(edge); got != want {
			t.Errorf("edgeApp(%q) = %q, want %q", edge, got, want)
		}
	}
}
