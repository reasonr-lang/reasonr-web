package web

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
	"github.com/reasonr-lang/reasonr-engine/kind"

	"github.com/reasonr-lang/reasonr-web/driver/places"
)

// recorder writes the lessons' instructions from their runs (reasonrd test
// --driver web --record dir; compiler plan 0045, T3): for each lesson a
// page in Markdown — its steps' texts, each with a screenshot of the step
// done — and a video of the steps with subtitles (WebVTT) and a voice-over
// of the same texts by speech synthesis (Piper), in one language of the
// app's texts (--record-lang). CI runs it again for each language, so an
// instruction never lags behind the system.
type recorder struct {
	dir   string
	lang  string // the texts' language; "" — the model's own
	voice string // the Piper voice of the language (an .onnx file); "" — no voice-over
	piper string // the Piper command

	mu      sync.Mutex
	scen    []reasonr.Scenario
	lessons map[string]*lessonRec
	order   []string
}

type lessonRec struct {
	title string
	who   string
	steps []stepRec
}

type stepRec struct {
	line  int
	text  string
	place string
	shot  string // the screenshot's file, in the lesson's directory
	video string // the step's video, in the lesson's directory
}

func newRecorder(dir, lang, voice string) *recorder {
	piper := os.Getenv("PIPER")
	if piper == "" {
		piper = "piper"
	}
	return &recorder{dir: dir, lang: lang, voice: voice, piper: piper, lessons: map[string]*lessonRec{}}
}

// model takes the lessons of a model: their hints by line.
func (r *recorder) model(m *reasonr.Model) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.scen = append(r.scen, m.Scenarios()...)
}

var notWord = regexp.MustCompile(`[^a-z0-9]+`)

// slug is a lesson's directory and files: "Taking an order by phone" →
// taking-an-order-by-phone.
func slug(title string) string {
	return strings.Trim(notWord.ReplaceAllString(strings.ToLower(title), "-"), "-")
}

// hint is the lesson and the text of the step at a place of a test, in
// the recorder's language.
func (r *recorder) hint(at reasonr.StepAt) (string, string) {
	for _, s := range r.scen {
		if s.Lesson == "" || !sameFile(s.File, at.File) || at.Line < s.Line || at.Line > s.End {
			continue
		}
		if t := s.Translated[r.lang][at.Line]; r.lang != "" && t != "" {
			return s.Lesson, t
		}
		return s.Lesson, s.Hints[at.Line]
	}
	return "", ""
}

// lessonsOnly picks the lessons one after another: recording runs them
// only.
func lessonsOnly() func(context.Context, []kind.TestEntry) (int, error) {
	next := 0
	return func(_ context.Context, tests []kind.TestEntry) (int, error) {
		for ; next < len(tests); next++ {
			if tests[next].Lesson != "" {
				next++
				return next - 1, nil
			}
		}
		return -1, nil
	}
}

// whoOf is who takes a lesson, as its page names them: a role, or an
// actor without its id (Drivers.Driver 84a2… → Driver).
func whoOf(who string) string {
	if i := strings.IndexByte(who, ' '); i > 0 && strings.Contains(who[:i], ".") {
		who = who[:i]
	}
	if i := strings.LastIndexByte(who, '.'); i >= 0 {
		who = who[i+1:]
	}
	return who
}

// sameFile reports whether two paths name one model file: the model's
// own paths are from its module or from its sources.
func sameFile(a, b string) bool {
	a, b = filepath.ToSlash(a), filepath.ToSlash(b)
	return a == b || strings.HasSuffix(a, "/"+b) || strings.HasSuffix(b, "/"+a)
}

// done records a lesson's step done through a place: its screenshot now,
// its video when the page closes. A step without its text (the data the
// lesson starts from) and a step already recorded (another run) are not.
func (r *recorder) done(ctx context.Context, page places.Page, place, who string) {
	at, ok := reasonr.StepOf(ctx)
	if !ok {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	lesson, text := r.hint(at)
	if lesson == "" || strings.TrimSpace(text) == "" {
		return
	}
	l := r.lessons[lesson]
	if l == nil {
		l = &lessonRec{title: lesson, who: whoOf(who)}
		r.lessons[lesson] = l
		r.order = append(r.order, lesson)
	}
	for _, s := range l.steps {
		if s.line == at.Line {
			return
		}
	}
	dir := filepath.Join(r.dir, slug(lesson))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return
	}
	n := len(l.steps) + 1
	st := stepRec{line: at.Line, text: strings.TrimSpace(text), place: place,
		shot: fmt.Sprintf("step-%d.%s.png", n, r.code()), video: fmt.Sprintf("step-%d.%s.webm", n, r.code())}
	_ = page.Screenshot(filepath.Join(dir, st.shot))
	if p, ok := page.(*page_); ok {
		p.afterClose(func() {
			if v := p.page.Video(); v != nil {
				if path, err := v.Path(); err == nil {
					_ = os.Rename(path, filepath.Join(dir, st.video))
				}
			}
		})
	}
	l.steps = append(l.steps, st)
}

// words are the pages' own words in the recorder's language.
func (r *recorder) words() map[string]string {
	if r.code() == "de" {
		return map[string]string{"who": "Wer", "video": "Video", "subtitles": "Untertitel", "step": "Schritt", "instructions": "Anleitungen"}
	}
	return map[string]string{"who": "Who", "video": "Video", "subtitles": "subtitles", "step": "Step", "instructions": "Instructions"}
}

// code is the language in the files' names.
func (r *recorder) code() string {
	if r.lang == "" {
		return "en"
	}
	return r.lang
}

// finish writes each lesson's page, subtitles and video, once the pages
// are closed and their videos written.
func (r *recorder) finish() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	var errs []string
	for _, title := range r.order {
		if err := r.write(r.lessons[title]); err != nil {
			errs = append(errs, title+": "+err.Error())
		}
	}
	if err := r.index(); err != nil {
		errs = append(errs, err.Error())
	}
	if len(errs) > 0 {
		return fmt.Errorf("the instructions: %s", strings.Join(errs, "; "))
	}
	return nil
}

func (r *recorder) write(l *lessonRec) error {
	dir := filepath.Join(r.dir, slug(l.title))
	base := slug(l.title) + "." + r.code()
	video, cues, err := r.video(dir, base, l)
	w := r.words()
	var b strings.Builder
	fmt.Fprintf(&b, "# %s\n\n", l.title)
	if l.who != "" {
		fmt.Fprintf(&b, "%s: %s.\n\n", w["who"], l.who)
	}
	if video != "" {
		fmt.Fprintf(&b, "%s: [%s](%s), %s [%s.vtt](%s.vtt).\n\n", w["video"], video, video, w["subtitles"], base, base)
	}
	for i, s := range l.steps {
		fmt.Fprintf(&b, "## %d.\n\n%s\n\n![%s %d](%s)\n\n", i+1, s.text, w["step"], i+1, s.shot)
	}
	if werr := os.WriteFile(filepath.Join(dir, base+".md"), []byte(b.String()), 0o644); werr != nil {
		return werr
	}
	if cues != "" {
		if werr := os.WriteFile(filepath.Join(dir, base+".vtt"), []byte(cues), 0o644); werr != nil {
			return werr
		}
	}
	return err
}

// index lists the lessons' pages of the language.
func (r *recorder) index() error {
	var b strings.Builder
	b.WriteString("# " + r.words()["instructions"] + "\n\n")
	titles := append([]string{}, r.order...)
	sort.Strings(titles)
	for _, t := range titles {
		fmt.Fprintf(&b, "- [%s](%s/%s.%s.md)\n", t, slug(t), slug(t), r.code())
	}
	return os.WriteFile(filepath.Join(r.dir, "README."+r.code()+".md"), []byte(b.String()), 0o644)
}

// video makes the lesson's video: each step's video as long as its voiced
// text (the last frame held), joined; and the subtitles' cues. Without
// ffmpeg there is none.
func (r *recorder) video(dir, base string, l *lessonRec) (string, string, error) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		return "", "", nil
	}
	var cues strings.Builder
	cues.WriteString("WEBVTT\n\n")
	var parts []string
	at := 0.0
	for i, s := range l.steps {
		seg := filepath.Join(dir, s.video)
		if _, err := os.Stat(seg); err != nil {
			return "", "", fmt.Errorf("step %d: no video", i+1)
		}
		dur := duration(seg)
		args := []string{"-y", "-v", "error", "-i", seg}
		audio := ""
		if r.voice != "" {
			audio = filepath.Join(dir, fmt.Sprintf("step-%d.%s.wav", i+1, r.code()))
			cmd := exec.Command(r.piper, "--model", r.voice, "--output_file", audio)
			cmd.Stdin = strings.NewReader(strings.ReplaceAll(s.text, "\n", " "))
			if out, err := cmd.CombinedOutput(); err != nil {
				return "", "", fmt.Errorf("piper: %v: %s", err, strings.TrimSpace(string(out)))
			}
			dur = max(dur, duration(audio)+0.6)
			args = append(args, "-i", audio)
		}
		out := filepath.Join(dir, fmt.Sprintf("part-%d.%s.mp4", i+1, r.code()))
		filter := fmt.Sprintf("[0:v]tpad=stop_mode=clone:stop_duration=%.2f,fps=25,scale=1280:-2[v]", dur+1)
		args = append(args, "-filter_complex", filter, "-map", "[v]")
		if audio != "" {
			args = append(args, "-map", "1:a", "-af", "apad", "-c:a", "aac")
		}
		args = append(args, "-t", fmt.Sprintf("%.2f", dur), "-c:v", "libx264", "-pix_fmt", "yuv420p", out)
		if o, err := exec.Command("ffmpeg", args...).CombinedOutput(); err != nil {
			return "", "", fmt.Errorf("ffmpeg: %v: %s", err, strings.TrimSpace(string(o)))
		}
		parts = append(parts, out)
		fmt.Fprintf(&cues, "%d\n%s --> %s\n%s\n\n", i+1, vttTime(at), vttTime(at+dur), s.text)
		at += dur
	}
	list := filepath.Join(dir, base+".parts.txt")
	var lb strings.Builder
	for _, p := range parts {
		fmt.Fprintf(&lb, "file '%s'\n", filepath.Base(p))
	}
	if err := os.WriteFile(list, []byte(lb.String()), 0o644); err != nil {
		return "", "", err
	}
	defer os.Remove(list)
	name := base + ".mp4"
	cmd := exec.Command("ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", filepath.Base(list), "-c", "copy", name)
	cmd.Dir = dir
	if o, err := cmd.CombinedOutput(); err != nil {
		return "", "", fmt.Errorf("ffmpeg concat: %v: %s", err, strings.TrimSpace(string(o)))
	}
	// The parts, the steps' videos and voices are in the video now.
	for i, p := range parts {
		_ = os.Remove(p)
		_ = os.Remove(filepath.Join(dir, l.steps[i].video))
		_ = os.Remove(filepath.Join(dir, fmt.Sprintf("step-%d.%s.wav", i+1, r.code())))
	}
	return name, cues.String(), nil
}

// duration is a media file's length in seconds (ffprobe); 0 when unknown.
func duration(file string) float64 {
	out, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file).Output()
	if err != nil {
		return 0
	}
	d, _ := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	return d
}

func vttTime(s float64) string {
	ms := int(s * 1000)
	return fmt.Sprintf("%02d:%02d:%02d.%03d", ms/3600000, ms/60000%60, ms/1000%60, ms%1000)
}
