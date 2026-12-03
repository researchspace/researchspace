/**
 * ResearchSpace
 * Copyright (C) 2020, © Trustees of the British Museum
 * Copyright (C) 2015-2019, metaphacts GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.

 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

package org.researchspace.data.rdf.container;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.eclipse.rdf4j.model.IRI;
import org.eclipse.rdf4j.model.Model;
import org.eclipse.rdf4j.model.Resource;
import org.eclipse.rdf4j.model.util.Models;
import org.eclipse.rdf4j.repository.RepositoryConnection;
import org.eclipse.rdf4j.repository.RepositoryException;
import org.researchspace.data.rdf.ModelUtils;
import org.researchspace.data.rdf.PointedGraph;
import org.researchspace.repository.MpRepositoryProvider;
import org.researchspace.vocabulary.PLATFORM;

/**
 * @author Artem Kozlov <ak@metaphacts.com>
 */
@LDPR(iri = SetContainer.IRI_STRING)
public class SetContainer extends DefaultLDPContainer {

    private static final Logger logger = LogManager.getLogger(SetContainer.class);

    public static final String IRI_STRING = "http://www.researchspace.org/resource/system/Set";
    public static final IRI IRI = vf.createIRI(IRI_STRING);

    private static final IRI setMemberPredicate = vf.createIRI("http://www.researchspace.org/resource/system/setItem");
    private static final IRI setVisibilityPredicate = vf
            .createIRI("http://www.researchspace.org/pattern/system/set/visible_in_group_with_id");

    public SetContainer(IRI uri, MpRepositoryProvider repositoryProvider) {
        super(uri, repositoryProvider);
    }

    @Override
    public IRI getResourceType() {
        return PLATFORM.SET_ITEM_TYPE;
    }

    @Override
    public IRI add(PointedGraph pointedGraph) throws RepositoryException {

        IRI setItem = Models
                .objectIRI(pointedGraph.getGraph().filter(pointedGraph.getPointer(), setMemberPredicate, null))
                .orElseThrow(() -> new IllegalArgumentException(
                        "Set item to be added must be linked from an auxiliary note with the predicate "
                                + setMemberPredicate));
        logger.trace("Checking whether identical item in set has already been created");
        IRI existingItem = checkForExistingItem(setItem, setMemberPredicate, false);
        if (existingItem != null) {
            logger.trace("Same  item has already been stored in set: " + existingItem + ". Updating meta-data.");
            Model newModel = ModelUtils.replaceSubjectAndObjects(pointedGraph.getGraph(), pointedGraph.getPointer(),
                    existingItem);
            // if same item already exists in set
            PointedGraph pg = new PointedGraph(existingItem, newModel);
            update(pg);
            return existingItem;
        } else {
            return super.add(pointedGraph);
        }
    }

    @Override
    public void update(PointedGraph pointedGraph) throws RepositoryException {
        super.update(pointedGraph);
    }

    /**
     * Deletes the set and its items, then every set item in other sets that points at this set
     * (for example the entry the clipboard adds to the user's Uncategorized set when a set is
     * created). Without this, those entries stay behind and show a set that no longer exists.
     * Used by every LDP delete of a set: the clipboard, the admin LDP section, and deleting a
     * container that holds sets.
     */
    @Override
    protected void delete(RepositoryConnection repConnection, Set<IRI> deleting) throws RepositoryException {
        boolean firstVisit = !deleting.contains(this.getResourceIRI());
        super.delete(repConnection, deleting);
        if (!firstVisit) {
            return;
        }

        // "visible in clipboard" flags (graph http://www.researchspace.org/sets/views_visibility)
        repConnection.remove(this.getResourceIRI(), setVisibilityPredicate, null);

        List<IRI> references = new ArrayList<>();
        for (Resource holder : getReadConnection().getStatements(null, setMemberPredicate, this.getResourceIRI())
                .subjects()) {
            if (holder instanceof IRI) {
                references.add((IRI) holder);
            }
        }

        for (IRI reference : references) {
            LDPResource instance = LDPImplManager.getLDPImplementation(reference,
                    getLdpApi().getLDPTypesFromRepository(reference), this.repositoryProvider);
            if (instance instanceof AbstractLDPResource) {
                logger.debug("Deleting set item " + reference + " that refers to the deleted set "
                        + this.getResourceIRI());
                ((AbstractLDPResource) instance).delete(repConnection, deleting);
            }
        }
    }
}
