/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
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

import { ReactElement, cloneElement, Children, Props as ReactProps, createFactory, createElement } from 'react';

import { Component } from 'platform/api/components';
import { Rdf } from 'platform/api/rdf';
import { LdpService } from 'platform/api/services/ldp';
import { refresh, navigateToResource } from 'platform/api/navigation';
import {SparqlClient} from 'platform/api/sparql';
import { getOverlaySystem } from 'platform/components/ui/overlay';
import { ConfirmationDialog } from 'platform/components/ui/confirmation-dialog';
import { addNotification } from 'platform/components/ui/notification';

interface Props extends ReactProps<RemoveFromContainerComponent> {
  container: string;
  iri: string;

  /* Use this prop to specify an ontology resource is being deleted, 
     so all associated KPs are also deleted */
  ontology?: boolean;

  /**
   * After deleting: 'reload' re-renders the page (components whose markup is unchanged keep their
   * data), 'hard-reload' reloads the browser page so every query runs again, any other value is the
   * IRI of a resource to navigate to.
   * @default 'reload'
   */
  postAction?: 'reload' | 'hard-reload' | string;

  /**
   * Ask for confirmation in a dialog before deleting. Deletion cannot be undone.
   * @default true
   */
  showConfirmation?: boolean;

  /**
   * Message of the confirmation dialog.
   */
  confirmationMessage?: string;
}

class RemoveFromContainerComponent extends Component<Props, {}> {
  public static defaultProps = {
    postAction: 'reload',
    showConfirmation: true,
  };

  public render() {
    const child = Children.only(this.props.children) as ReactElement<any>;
    const props = {
      onClick: this.onClick,
    };
    return cloneElement(child, props);
  }

  private onClick = () => {
    if (!this.props.showConfirmation) {
      this.deleteItem();
      return;
    }
    const dialogRef = 'ldp-remove-from-container-confirmation';
    const onHide = () => getOverlaySystem().hide(dialogRef);
    getOverlaySystem().show(
      dialogRef,
      createElement(ConfirmationDialog, {
        title: 'Delete',
        message:
          this.props.confirmationMessage ||
          'Do you really want to delete this resource? This cannot be undone.',
        onHide,
        onConfirm: (confirm: boolean) => {
          onHide();
          if (confirm) {
            this.deleteItem();
          }
        },
      })
    );
  };

  private deleteItem = () => {
    if (this.props.ontology)
      this.deleteOntologyAndKPs();
    else 
      new LdpService(this.props.container, this.context.semanticContext)
        .deleteResource(Rdf.iri(this.props.iri))
        .observe({
          value: () => this.afterDelete(),
          error: (error) =>
            addNotification({ level: 'error', message: 'Could not delete ' + this.props.iri }, error),
        });
  };

  private afterDelete() {
    if (this.props.postAction === 'hard-reload') {
      window.location.reload();
    } else if (this.props.postAction === 'reload') {
      refresh();
    } else {
      navigateToResource(Rdf.iri(this.props.postAction)).onValue((v) => v);
    }
  }

  private deleteOntologyAndKPs(){
    //first delete KPs
    const delimeter = !this.props.iri.endsWith("/")?"/":"";
    const ontologyIriGraph = Rdf.iri(this.props.iri+delimeter+"context");
    const kpsSelectQuery = "prefix owl: <http://www.w3.org/2002/07/owl#> "+
                           "prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> "+
                           "SELECT ?kp WHERE { "+
                           "  ?kp a <http://www.researchspace.org/resource/system/fields/Field> . "+          
                           "  graph " + ontologyIriGraph + " {" +
                           "    ?kp a ?type . VALUES ?type {owl:ObjectProperty owl:DatatypeProperty owl:AnnotationProperty rdf:Property} } "+                                         
                           "}";

    SparqlClient.select(kpsSelectQuery).onValue(( results ) => {
      for (const binding of results.results.bindings) {
        const { kp } = binding;
        new LdpService(kp.value, this.context.semanticContext)
          .deleteResource(Rdf.iri(kp.value)).onValue(() => {});       
      }});
    
    //delete ontology last
    new LdpService(this.props.container, this.context.semanticContext)
        .deleteResource(Rdf.iri(this.props.iri))
        .onValue(() => {
          if (this.props.postAction === 'reload') {
            refresh();
          } else {
            navigateToResource(Rdf.iri(this.props.postAction)).onValue((v) => v);
          }
        });
  }
}

export type component = RemoveFromContainerComponent;
export const component = RemoveFromContainerComponent;
export const factory = createFactory(component);
export default component;
