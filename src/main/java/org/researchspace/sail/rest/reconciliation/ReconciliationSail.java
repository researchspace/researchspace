/**
 * Copyright (c) 2026 ResearchSpace contributors.
 * 
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package org.researchspace.sail.rest.reconciliation;

import org.eclipse.rdf4j.sail.SailException;
import org.researchspace.sail.rest.RESTSail;
import org.researchspace.sail.rest.RESTSailConfig;

/**
 * {@link RESTSail} for any service implementing the
 * <a href="https://www.w3.org/community/reports/reconciliation/CG-FINAL-specs-0.2-20230410/">
 * Reconciliation Service API</a>, see {@link ReconciliationSailConnection}.
 */
public class ReconciliationSail extends RESTSail {

    public ReconciliationSail(RESTSailConfig config) {
        super(config);
    }

    @Override
    protected ReconciliationSailConnection getConnectionInternal() throws SailException {
        return new ReconciliationSailConnection(this);
    }
}
