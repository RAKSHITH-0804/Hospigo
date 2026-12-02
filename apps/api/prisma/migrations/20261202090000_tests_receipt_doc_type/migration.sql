-- Phase 2.4 item 5: investigations / tests bill receipt as its own print document type.
ALTER TYPE "print_doc_type" ADD VALUE IF NOT EXISTS 'TESTS_RECEIPT';
