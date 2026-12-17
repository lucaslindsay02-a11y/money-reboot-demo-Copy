// The provider uses Go templates. Compile and render the exact staged HTML
// with fictional data before accepting the browser integration.
package templates_test

import (
	"bytes"
	"html"
	"html/template"
	"net/url"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
)

func TestBrandedAuthTemplates(t *testing.T) {
	_, here, _, _ := runtime.Caller(0)
	root := filepath.Dir(filepath.Dir(here))
	app := "https://money-reboot-demo.onrender.com"
	auth := "https://abgkkvkcslezrmbqxbht.supabase.co/auth/v1/verify"
	for _, tc := range []struct{ file, kind string }{{"confirmation", "email"}, {"recovery", "recovery"}, {"invite", "invite"}} {
		t.Run(tc.file, func(t *testing.T) {
			hash := strings.Repeat("a", 56)
			query := url.Values{"token": {hash}, "type": {tc.kind}, "redirect_to": {app + "/"}}
			source := auth + "?" + query.Encode()
			tmpl, err := template.ParseFiles(filepath.Join(root, "supabase", "templates", tc.file+".html"))
			if err != nil {
				t.Fatal(err)
			}
			var rendered bytes.Buffer
			if err := tmpl.Execute(&rendered, map[string]string{"SiteURL": app, "TokenHash": hash, "ConfirmationURL": source}); err != nil {
				t.Fatal(err)
			}
			hrefs := regexp.MustCompile(`href="([^"]+)"`).FindAllStringSubmatch(rendered.String(), -1)
			if len(hrefs) != 1 {
				t.Fatal("expected exactly one confirmation link")
			}
			outer, err := url.Parse(html.UnescapeString(hrefs[0][1]))
			if err != nil {
				t.Fatal("invalid confirmation URL")
			}
			if tc.kind == "invite" || tc.kind == "recovery" {
				path := map[string]string{"invite": "/activate.html#invite=", "recovery": "/auth-confirm.html#recovery="}[tc.kind]
				if outer.String() != app+path+hash || strings.Count(rendered.String(), hash) != 1 || strings.Contains(rendered.String(), "supabase.co") {
					t.Fatal("expected one first-party fragment and no provider URL")
				}
				return
			}
			if outer.Scheme+"://"+outer.Host != app || outer.Path != "/auth-confirm.html" || outer.RawQuery != "" {
				t.Fatal("confirmation URL is not on the approved first-party page")
			}
			// RawFragment preserves percent escapes. EscapedFragment uses it
			// when valid and corresponds to what URLSearchParams sees in JS.
			fragment, err := url.ParseQuery(outer.EscapedFragment())
			if err != nil || len(fragment) != 1 || fragment.Get("confirmation_url") != source {
				t.Fatal("nested verification URL was not transported intact")
			}
		})
	}
}
