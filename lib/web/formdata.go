package web

import (
	"bytes"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/textproto"
	"strings"
	"sync"

	"github.com/comoland/como/js"
)

const (
	formValueKindText = "text"
	formValueKindBlob = "blob"
)

type formEntry struct {
	Name        string
	ValueKind   string
	Text        string
	BlobParts   []string
	Filename    string
	ContentType string
}

type formEntryPayload struct {
	Name        string   `mapstructure:"name"`
	ValueKind   string   `mapstructure:"valueKind"`
	Text        string   `mapstructure:"text"`
	BlobParts   []string `mapstructure:"blobParts"`
	Filename    string   `mapstructure:"filename"`
	ContentType string   `mapstructure:"contentType"`
}

type formDataRecord struct {
	entries []formEntry
}

type formDataStore struct {
	mu      sync.RWMutex
	records map[string]*formDataRecord
}

func newFormDataStore() *formDataStore {
	return &formDataStore{
		records: make(map[string]*formDataRecord),
	}
}

func (s *formDataStore) create() string {
	s.mu.Lock()
	defer s.mu.Unlock()

	id := generateUUID()
	s.records[id] = &formDataRecord{
		entries: make([]formEntry, 0),
	}
	return id
}

func (s *formDataStore) get(id string) (*formDataRecord, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	record, ok := s.records[id]
	if !ok {
		return nil, fmt.Errorf("formdata not found: %s", id)
	}
	return record, nil
}

func (s *formDataStore) remove(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.records, id)
}

func (s *formDataStore) clone(id string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	record, ok := s.records[id]
	if !ok {
		return "", fmt.Errorf("formdata not found: %s", id)
	}

	clonedEntries := make([]formEntry, len(record.entries))
	copy(clonedEntries, record.entries)

	newID := generateUUID()
	s.records[newID] = &formDataRecord{
		entries: clonedEntries,
	}
	return newID, nil
}

func payloadToEntry(payload formEntryPayload) (formEntry, error) {
	if payload.Name == "" {
		return formEntry{}, fmt.Errorf("entry name is required")
	}

	switch payload.ValueKind {
	case formValueKindText:
		return formEntry{
			Name:      payload.Name,
			ValueKind: formValueKindText,
			Text:      payload.Text,
		}, nil
	case formValueKindBlob:
		if len(payload.BlobParts) == 0 {
			return formEntry{}, fmt.Errorf("blob entry requires blobParts")
		}
		filename := payload.Filename
		if filename == "" {
			filename = "blob"
		}
		return formEntry{
			Name:        payload.Name,
			ValueKind:   formValueKindBlob,
			BlobParts:   append([]string(nil), payload.BlobParts...),
			Filename:    filename,
			ContentType: payload.ContentType,
		}, nil
	default:
		return formEntry{}, fmt.Errorf("unsupported valueKind '%s'", payload.ValueKind)
	}
}

func readBlobPartBytes(partIDs []string) ([]byte, error) {
	if len(partIDs) == 0 {
		return []byte{}, nil
	}

	var result []byte
	for _, partID := range partIDs {
		part, err := globalBlobStore.GetPart(partID)
		if err != nil {
			return nil, err
		}

		chunk, err := part.Read()
		if err != nil {
			return nil, err
		}
		result = append(result, chunk...)
	}
	return result, nil
}

func encodeFormDataEntries(entries []formEntry) (contentType string, body []byte, err error) {
	buf := new(bytes.Buffer)
	writer := multipart.NewWriter(buf)

	for _, entry := range entries {
		switch entry.ValueKind {
		case formValueKindText:
			field, fieldErr := writer.CreateFormField(entry.Name)
			if fieldErr != nil {
				return "", nil, fieldErr
			}
			if _, fieldErr = field.Write([]byte(entry.Text)); fieldErr != nil {
				return "", nil, fieldErr
			}
		case formValueKindBlob:
			filename := entry.Filename
			if filename == "" {
				filename = "blob"
			}

			h := make(textproto.MIMEHeader)
			h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="%s"; filename="%s"`, escapeQuotes(entry.Name), escapeQuotes(filename)))
			if entry.ContentType != "" {
				h.Set("Content-Type", entry.ContentType)
			}

			part, partErr := writer.CreatePart(h)
			if partErr != nil {
				return "", nil, partErr
			}

			data, readErr := readBlobPartBytes(entry.BlobParts)
			if readErr != nil {
				return "", nil, readErr
			}
			if _, writeErr := part.Write(data); writeErr != nil {
				return "", nil, writeErr
			}
		default:
			return "", nil, fmt.Errorf("unknown form entry kind: %s", entry.ValueKind)
		}
	}

	contentType = writer.FormDataContentType()
	if closeErr := writer.Close(); closeErr != nil {
		return "", nil, closeErr
	}

	return contentType, buf.Bytes(), nil
}

func encodeFormDataByID(store *formDataStore, id string) (contentType string, body []byte, err error) {
	record, err := store.get(id)
	if err != nil {
		return "", nil, err
	}
	return encodeFormDataEntries(record.entries)
}

func escapeQuotes(value string) string {
	return strings.ReplaceAll(value, `"`, `\"`)
}

func entryToValueMap(entry formEntry) map[string]interface{} {
	if entry.ValueKind == formValueKindText {
		return map[string]interface{}{
			"kind":  formValueKindText,
			"value": entry.Text,
		}
	}

	return map[string]interface{}{
		"kind":        formValueKindBlob,
		"blobParts":   append([]string(nil), entry.BlobParts...),
		"filename":    entry.Filename,
		"contentType": entry.ContentType,
	}
}

func decodeMultipartFormData(body []byte, contentType string) ([]formEntry, error) {
	mediaType, params, err := mime.ParseMediaType(contentType)
	if err != nil {
		return nil, fmt.Errorf("invalid content type: %w", err)
	}

	if !strings.HasPrefix(mediaType, "multipart/form-data") {
		return nil, fmt.Errorf("content type must be multipart/form-data")
	}

	boundary, ok := params["boundary"]
	if !ok || boundary == "" {
		return nil, fmt.Errorf("multipart boundary missing")
	}

	reader := multipart.NewReader(bytes.NewReader(body), boundary)
	entries := make([]formEntry, 0)

	for {
		part, partErr := reader.NextPart()
		if partErr == io.EOF {
			break
		}
		if partErr != nil {
			return nil, partErr
		}

		name := part.FormName()
		if name == "" {
			part.Close()
			continue
		}

		data, readErr := io.ReadAll(part)
		part.Close()
		if readErr != nil {
			return nil, readErr
		}

		filename := part.FileName()
		if filename != "" {
			partID := globalBlobStore.InsertPart(&InMemoryBlobPart{data: data})
			contentTypeHeader := part.Header.Get("Content-Type")
			entries = append(entries, formEntry{
				Name:        name,
				ValueKind:   formValueKindBlob,
				BlobParts:   []string{partID},
				Filename:    filename,
				ContentType: contentTypeHeader,
			})
			continue
		}

		entries = append(entries, formEntry{
			Name:      name,
			ValueKind: formValueKindText,
			Text:      string(data),
		})
	}

	return entries, nil
}

var globalFormDataStore = newFormDataStore()

func registerFormData(ctx *js.Context) {
	mod := ctx.NewModule("formdata.go")
	store := globalFormDataStore

	mod.Export("op_formdata_create", func(args js.Arguments) interface{} {
		return store.create()
	})

	mod.Export("op_formdata_append", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("op_formdata_append requires id and entry")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		payload := formEntryPayload{}
		if err := args.GetMap(1, &payload); err != nil {
			return ctx.Throw(err.Error())
		}

		entry, err := payloadToEntry(payload)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		record, err := store.get(id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		store.mu.Lock()
		record.entries = append(record.entries, entry)
		store.mu.Unlock()
		return nil
	})

	mod.Export("op_formdata_set", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("op_formdata_set requires id and entry")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		payload := formEntryPayload{}
		if err := args.GetMap(1, &payload); err != nil {
			return ctx.Throw(err.Error())
		}

		entry, err := payloadToEntry(payload)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		record, err := store.get(id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		store.mu.Lock()
		filtered := make([]formEntry, 0, len(record.entries))
		for _, existing := range record.entries {
			if existing.Name != entry.Name {
				filtered = append(filtered, existing)
			}
		}
		filtered = append(filtered, entry)
		record.entries = filtered
		store.mu.Unlock()
		return nil
	})

	mod.Export("op_formdata_delete", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("op_formdata_delete requires id and name")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		name, ok := args.Get(1).(string)
		if !ok {
			return ctx.Throw("entry name must be a string")
		}

		record, err := store.get(id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		store.mu.Lock()
		filtered := make([]formEntry, 0, len(record.entries))
		for _, existing := range record.entries {
			if existing.Name != name {
				filtered = append(filtered, existing)
			}
		}
		record.entries = filtered
		store.mu.Unlock()
		return nil
	})

	mod.Export("op_formdata_get", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("op_formdata_get requires id and name")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		name, ok := args.Get(1).(string)
		if !ok {
			return ctx.Throw("entry name must be a string")
		}

		record, err := store.get(id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		for _, entry := range record.entries {
			if entry.Name == name {
				return entryToValueMap(entry)
			}
		}

		return nil
	})

	mod.Export("op_formdata_get_all", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("op_formdata_get_all requires id and name")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		name, ok := args.Get(1).(string)
		if !ok {
			return ctx.Throw("entry name must be a string")
		}

		record, err := store.get(id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		values := make([]interface{}, 0)
		for _, entry := range record.entries {
			if entry.Name == name {
				values = append(values, entryToValueMap(entry))
			}
		}

		return values
	})

	mod.Export("op_formdata_has", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("op_formdata_has requires id and name")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		name, ok := args.Get(1).(string)
		if !ok {
			return ctx.Throw("entry name must be a string")
		}

		record, err := store.get(id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		for _, entry := range record.entries {
			if entry.Name == name {
				return true
			}
		}

		return false
	})

	mod.Export("op_formdata_entries", func(args js.Arguments) interface{} {
		if args.Len() < 1 {
			return ctx.Throw("op_formdata_entries requires id")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		record, err := store.get(id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		entries := make([]interface{}, 0, len(record.entries))
		for _, entry := range record.entries {
			entries = append(entries, map[string]interface{}{
				"name":  entry.Name,
				"value": entryToValueMap(entry),
			})
		}

		return entries
	})

	mod.Export("op_formdata_encode", func(args js.Arguments) interface{} {
		if args.Len() < 1 {
			return ctx.Throw("op_formdata_encode requires id")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		contentType, body, err := encodeFormDataByID(store, id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		return map[string]interface{}{
			"contentType": contentType,
			"bytes":       body,
		}
	})

	mod.Export("op_formdata_decode", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("op_formdata_decode requires bytes and contentType")
		}

		body, err := args.GetTypedArray(0)
		if err != nil {
			return ctx.Throw("first argument must be Uint8Array")
		}

		contentType, ok := args.Get(1).(string)
		if !ok {
			return ctx.Throw("contentType must be a string")
		}

		entries, decodeErr := decodeMultipartFormData(body, contentType)
		if decodeErr != nil {
			return ctx.Throw(decodeErr.Error())
		}

		id := store.create()
		record, recordErr := store.get(id)
		if recordErr != nil {
			return ctx.Throw(recordErr.Error())
		}

		store.mu.Lock()
		record.entries = entries
		store.mu.Unlock()

		return id
	})

	mod.Export("op_formdata_clone", func(args js.Arguments) interface{} {
		if args.Len() < 1 {
			return ctx.Throw("op_formdata_clone requires id")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("formdata id must be a string")
		}

		clonedID, err := store.clone(id)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		return clonedID
	})

	mod.Export("op_formdata_remove", func(args js.Arguments) interface{} {
		if args.Len() < 1 {
			return nil
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return nil
		}

		store.remove(id)
		return nil
	})
}
