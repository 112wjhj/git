---
name: pre-upload-check
description: This skill should be used when the user requests a pre-upload code review or asks to check code before uploading/submission. It performs a comprehensive code review of all modified files, identifies bugs, and automatically writes an update changelog entry with an auto-incremented version number.
---

# Pre-Upload Check & Changelog Generation

## Purpose

Perform a comprehensive code review of all modified files before uploading, identify and fix bugs, and automatically generate an update changelog entry with an auto-incremented version number.

## When to Use

Trigger this skill when the user asks to:
- Check code before uploading
- Prepare for submission
- Do a final review before release
- Verify everything is ready to ship

## Workflow

### Step 1: Identify All Modified Files

Run `git status --short` and `git diff --stat` to identify all modified, added, and deleted files since the last commit. Categorize them by type:
- Modified files (M)
- New/untracked files (??)
- Deleted files

### Step 2: Comprehensive Code Review

For each modified file, perform the following checks:

#### 2.1 Syntax & Reference Check
- Search for references to deleted modules/functions that no longer exist
- Search for undefined variables or missing imports
- Verify all `require()` paths are correct
- Check for leftover references to removed features

#### 2.2 Layout & Style Check
- Verify `box-sizing: border-box` is present on elements with `width: 100%` + `padding`
- Check for elements that may cause horizontal overflow or offset
- Verify flex layouts have proper `align-items` settings
- Check that `max-width` constraints exist for tablet adaptation

#### 2.3 Logic Check
- Verify conditional logic (if/else, wx:if) is correct
- Check that data fields referenced in WXML exist in JS data
- Verify event handlers (bindtap, catchtap) have corresponding methods
- Check for potential null/undefined access

#### 2.4 Cross-File Consistency
- If multiple subpackages (e.g., bank1-4) share the same structure, verify all are updated consistently
- Check that global styles (theme.wxss, app.wxss) don't conflict with page styles

### Step 3: Fix Issues Found

Fix all issues found during the review. Common fixes include:
- Adding `box-sizing: border-box` to elements with width + padding
- Removing orphaned files that are no longer referenced
- Adding null checks before property access
- Fixing inconsistent updates across subpackages

### Step 4: Generate Changelog

#### 4.1 Read Current Changelog
Read `miniprogram/utils/changelog.js` to find:
- `CURRENT_VERSION` — the current version string
- The latest entry in the `CHANGELOG` array

#### 4.2 Auto-Increment Version
Parse the current version number and increment the last digit:
- `1.0.11` → `1.0.12`
- `1.0.9` → `1.0.10` (handle carry-over)

#### 4.3 Write Changelog Entry

Add a new entry to the top of the `CHANGELOG` array with:

```javascript
{
  version: '<new-version>',
  date: '<today-date>',
  title: '<short-title>',
  items: [
    '<new-feature-1>',
    '? 修复了一些已知问题'
  ],
  note: '<short-note-to-users>'
}
```

**Changelog Writing Guidelines:**
- Keep it concise: only list user-visible new features and a single "fixed some bugs" line
- Do NOT list every internal change, refactoring, or minor fix
- Do NOT mention features that were added and then removed in the same version
- Use emoji prefixes for items (? new feature, ? bug fix, ? content, etc.)
- The `note` field should be short and friendly
- If there are no new features, only list "? 修复了一些已知问题"
- Update `CURRENT_VERSION` to match the new version

#### 4.4 Lint Check
Run linter on `changelog.js` to verify no syntax errors.

### Step 5: Output Report

Provide a summary report with:
- List of all files reviewed
- Issues found and fixed (with details)
- Issues found but NOT fixed (with risk assessment)
- The generated changelog entry
- Final verdict: ? Ready to upload / ? Has blocking issues
