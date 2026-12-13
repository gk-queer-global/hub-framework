package sqlitestore

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/QueerGlobal/hub-framework/adapter/repository/document"
	sqlite "modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"
)

// Collection is a document.Collection backed by one SQLite table.
type Collection struct {
	db    *sql.DB
	name  string
	table string
}

var _ document.Collection = (*Collection)(nil)

const columns = "seq, id, version, data, search_text"

// Insert implements document.Collection.
func (c *Collection) Insert(ctx context.Context, doc document.Document) (document.Document, error) {
	if doc.ID == "" {
		return document.Document{}, fmt.Errorf("sqlitestore: insert into %s: %w: empty id", c.name, document.ErrInvalidQuery)
	}
	row := c.db.QueryRowContext(ctx,
		fmt.Sprintf(`INSERT INTO %q (id, version, data, search_text) VALUES (?, 1, ?, ?) RETURNING %s`, c.table, columns),
		doc.ID, string(doc.Data), normalise(doc.SearchText))
	stored, err := scan(row)
	if err != nil {
		if isUniqueViolation(err) {
			return document.Document{}, fmt.Errorf("sqlitestore: insert %s/%s: %w", c.name, doc.ID, document.ErrDuplicateID)
		}
		return document.Document{}, fmt.Errorf("sqlitestore: insert %s/%s: %w", c.name, doc.ID, err)
	}
	return stored, nil
}

// Get implements document.Collection.
func (c *Collection) Get(ctx context.Context, id string) (document.Document, error) {
	row := c.db.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM %q WHERE id = ?`, columns, c.table), id)
	stored, err := scan(row)
	if errors.Is(err, sql.ErrNoRows) {
		return document.Document{}, fmt.Errorf("sqlitestore: get %s/%s: %w", c.name, id, document.ErrNotFound)
	}
	if err != nil {
		return document.Document{}, fmt.Errorf("sqlitestore: get %s/%s: %w", c.name, id, err)
	}
	return stored, nil
}

// Replace implements document.Collection. The version check and the write
// happen in one UPDATE statement, so two concurrent replaces of the same
// version cannot both succeed.
func (c *Collection) Replace(ctx context.Context, doc document.Document) (document.Document, error) {
	row := c.db.QueryRowContext(ctx,
		fmt.Sprintf(`UPDATE %q SET data = ?, search_text = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING %s`, c.table, columns),
		string(doc.Data), normalise(doc.SearchText), doc.ID, doc.Version)
	stored, err := scan(row)
	if errors.Is(err, sql.ErrNoRows) {
		if _, getErr := c.Get(ctx, doc.ID); getErr != nil {
			return document.Document{}, fmt.Errorf("sqlitestore: replace: %w", getErr)
		}
		return document.Document{}, fmt.Errorf("sqlitestore: replace %s/%s at version %d: %w", c.name, doc.ID, doc.Version, document.ErrVersionConflict)
	}
	if err != nil {
		return document.Document{}, fmt.Errorf("sqlitestore: replace %s/%s: %w", c.name, doc.ID, err)
	}
	return stored, nil
}

// Find implements document.Collection.
func (c *Collection) Find(ctx context.Context, query document.Query) (document.Page, error) {
	if err := query.Validate(); err != nil {
		return document.Page{}, fmt.Errorf("sqlitestore: find in %s: %w", c.name, err)
	}
	where, args := whereClause(query)

	var total int
	if err := c.db.QueryRowContext(ctx, fmt.Sprintf(`SELECT COUNT(*) FROM %q%s`, c.table, where), args...).Scan(&total); err != nil {
		return document.Page{}, fmt.Errorf("sqlitestore: count %s: %w", c.name, err)
	}

	limit := query.Limit
	if limit == 0 {
		limit = -1 // SQLite: no limit
	}
	rows, err := c.db.QueryContext(ctx,
		fmt.Sprintf(`SELECT %s FROM %q%s ORDER BY seq DESC LIMIT ? OFFSET ?`, columns, c.table, where),
		append(args, limit, query.Offset)...)
	if err != nil {
		return document.Page{}, fmt.Errorf("sqlitestore: find in %s: %w", c.name, err)
	}
	defer rows.Close()

	page := document.Page{Total: total, Documents: []document.Document{}}
	for rows.Next() {
		stored, err := scan(rows)
		if err != nil {
			return document.Page{}, fmt.Errorf("sqlitestore: read %s: %w", c.name, err)
		}
		page.Documents = append(page.Documents, stored)
	}
	if err := rows.Err(); err != nil {
		return document.Page{}, fmt.Errorf("sqlitestore: read %s: %w", c.name, err)
	}
	return page, nil
}

// whereClause builds the WHERE clause; field names were validated, values
// are bound as parameters.
func whereClause(query document.Query) (string, []any) {
	var conditions []string
	var args []any
	for _, filter := range query.Filters {
		conditions = append(conditions, fmt.Sprintf("json_extract(data, '$.%s') = ?", filter.Field))
		args = append(args, filter.Value)
	}
	for _, word := range query.Words {
		word = normalise(word)
		if word == "" {
			continue
		}
		conditions = append(conditions, "instr(search_text, ?) > 0")
		args = append(args, word)
	}
	if len(conditions) == 0 {
		return "", args
	}
	return " WHERE " + strings.Join(conditions, " AND "), args
}

// normalise lower-cases text with Go's Unicode rules; SQLite's own lower()
// only folds ASCII.
func normalise(text string) string { return strings.ToLower(strings.TrimSpace(text)) }

type scanner interface{ Scan(dest ...any) error }

func scan(row scanner) (document.Document, error) {
	var doc document.Document
	var data string
	if err := row.Scan(&doc.Seq, &doc.ID, &doc.Version, &data, &doc.SearchText); err != nil {
		return document.Document{}, err
	}
	doc.Data = []byte(data)
	return doc, nil
}

func isUniqueViolation(err error) bool {
	var sqliteErr *sqlite.Error
	if errors.As(err, &sqliteErr) {
		return sqliteErr.Code() == sqlite3.SQLITE_CONSTRAINT_UNIQUE
	}
	return false
}
