// Package sqlitestore implements document.Collection on SQLite through the
// pure-Go modernc.org/sqlite driver, so binaries stay CGO-free. Each
// collection is one table; documents are JSON text, filters use json_extract
// and can be backed by expression indexes.
package sqlitestore

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/QueerGlobal/hub-framework/adapter/repository/document"
	_ "modernc.org/sqlite" // registers the "sqlite" database/sql driver
)

// Options tunes how the database is opened.
type Options struct {
	// BusyTimeout is how long a writer waits for the write lock; default 5s.
	BusyTimeout time.Duration
}

// Store is an open SQLite database holding document collections.
type Store struct {
	db *sql.DB
}

// Open opens (creating if needed) the SQLite database file at path in WAL
// mode, which lets readers proceed while one writer commits.
func Open(ctx context.Context, path string, options Options) (*Store, error) {
	if strings.TrimSpace(path) == "" {
		return nil, errors.New("sqlitestore: database path is empty")
	}
	busy := options.BusyTimeout
	if busy == 0 {
		busy = 5 * time.Second
	}
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(%d)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_txlock=immediate",
		path, busy.Milliseconds())
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("sqlitestore: open %s: %w", path, err)
	}
	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("sqlitestore: connect %s: %w", path, err)
	}
	return &Store{db: db}, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }

// Ping checks the database is reachable, for health checks.
func (s *Store) Ping(ctx context.Context) error { return s.db.PingContext(ctx) }

// CollectionOptions describes a collection's indexes.
type CollectionOptions struct {
	// IndexedFields get an expression index on (field, seq DESC) so equality
	// filters on them, ordered newest first, avoid a full scan.
	IndexedFields []string
}

// Collection returns the named collection, creating its table and indexes if
// they do not exist yet. Creation is idempotent.
func (s *Store) Collection(ctx context.Context, name string, options CollectionOptions) (*Collection, error) {
	if err := document.ValidateName(name); err != nil {
		return nil, fmt.Errorf("sqlitestore: collection: %w", err)
	}
	table := "doc_" + name
	statements := []string{
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %q (
			seq         INTEGER PRIMARY KEY AUTOINCREMENT,
			id          TEXT    NOT NULL UNIQUE,
			version     INTEGER NOT NULL,
			data        TEXT    NOT NULL CHECK (json_valid(data)),
			search_text TEXT    NOT NULL DEFAULT ''
		)`, table),
	}
	for _, field := range options.IndexedFields {
		if err := document.ValidateName(field); err != nil {
			return nil, fmt.Errorf("sqlitestore: collection %s index: %w", name, err)
		}
		statements = append(statements, fmt.Sprintf(
			`CREATE INDEX IF NOT EXISTS %q ON %q (json_extract(data, '$.%s'), seq DESC)`,
			"idx_"+name+"_"+field, table, field))
	}
	for _, statement := range statements {
		if _, err := s.db.ExecContext(ctx, statement); err != nil {
			return nil, fmt.Errorf("sqlitestore: create collection %s: %w", name, err)
		}
	}
	return &Collection{db: s.db, name: name, table: table}, nil
}
