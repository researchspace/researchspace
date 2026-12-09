/**
 * Copyright (c) 2026 ResearchSpace contributors.
 * 
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package org.researchspace.sail.rest.reconciliation;

import org.eclipse.rdf4j.sail.Sail;
import org.eclipse.rdf4j.sail.config.SailConfigException;
import org.eclipse.rdf4j.sail.config.SailImplConfig;
import org.researchspace.sail.rest.RESTSailConfig;
import org.researchspace.sail.rest.RESTSailFactory;

public class ReconciliationSailFactory extends RESTSailFactory {

    public static final String SAIL_TYPE = "researchspace:ReconciliationSail";

    @Override
    public String getSailType() {
        return SAIL_TYPE;
    }

    @Override
    public SailImplConfig getConfig() {
        RESTSailConfig config = new RESTSailConfig();
        config.setType(SAIL_TYPE);
        return config;
    }

    @Override
    public Sail getSail(SailImplConfig originalConfig) throws SailConfigException {
        if (!(originalConfig instanceof RESTSailConfig)) {
            throw new SailConfigException("Wrong config type: " + originalConfig.getClass().getCanonicalName() + ". ");
        }
        return new ReconciliationSail((RESTSailConfig) originalConfig);
    }
}
