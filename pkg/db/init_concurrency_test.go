package db

import (
	"path/filepath"
	"sync"
	"testing"
)

func TestInitDBConcurrentReadsAndCacheInvalidation(t *testing.T) {
	base := t.TempDir()
	pathA := filepath.Join(base, "a", "gateway.json")
	pathB := filepath.Join(base, "b", "gateway.json")

	InitDB(pathA)
	if err := UpdateStore(func(s *Store) error { s.NextAPIID = 101; return nil }); err != nil {
		t.Fatal(err)
	}
	InitDB(pathB)
	if err := UpdateStore(func(s *Store) error { s.NextAPIID = 202; return nil }); err != nil {
		t.Fatal(err)
	}

	stop := make(chan struct{})
	results := make(chan error, 4)
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				select {
				case <-stop:
					results <- nil
					return
				default:
				}
				p := UsageStatsFilePath()
				if p == "" || !filepath.IsAbs(p) {
					results <- &pathError{p}
					return
				}
				if _, err := ReadStore(); err != nil {
					results <- err
					return
				}
			}
		}()
	}
	for i := 0; i < 12; i++ {
		if i%2 == 0 {
			InitDB(pathA)
		} else {
			InitDB(pathB)
		}
	}
	close(stop)
	wg.Wait()
	close(results)
	for err := range results {
		if err != nil {
			t.Fatal(err)
		}
	}

	InitDB(pathA)
	if s, err := ReadStore(); err != nil || s.NextAPIID != 101 {
		t.Fatalf("store A cache not restored from its own file: NextAPIID=%d err=%v", s.NextAPIID, err)
	}
	InitDB(pathB)
	if s, err := ReadStore(); err != nil || s.NextAPIID != 202 {
		t.Fatalf("store B cache not restored from its own file: NextAPIID=%d err=%v", s.NextAPIID, err)
	}
}

type pathError struct{ p string }

func (e *pathError) Error() string { return "invalid usage stats path: " + e.p }
