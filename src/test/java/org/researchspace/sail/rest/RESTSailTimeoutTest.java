/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package org.researchspace.sail.rest;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;

import javax.ws.rs.ProcessingException;
import javax.ws.rs.client.Client;
import javax.ws.rs.client.ClientBuilder;

import org.eclipse.rdf4j.model.Model;
import org.eclipse.rdf4j.model.Resource;
import org.eclipse.rdf4j.model.impl.LinkedHashModel;
import org.eclipse.rdf4j.model.impl.SimpleValueFactory;
import org.eclipse.rdf4j.sail.config.SailConfigException;
import org.junit.Test;
import org.researchspace.repository.MpRepositoryVocabulary;

/**
 * A REST service that accepts connections but does not answer must fail the
 * request after the read timeout instead of holding it indefinitely.
 */
public class RESTSailTimeoutTest {

    @Test
    public void unansweredRequestFailsAfterTheReadTimeout() throws Exception {
        RESTSailConfig config = new RESTSailConfig();
        config.setReadTimeout(300);

        try (ServerSocket server = new ServerSocket(0)) {
            // accept the connection and keep it open without answering
            Thread acceptor = new Thread(() -> {
                try (Socket socket = server.accept()) {
                    Thread.sleep(10_000);
                } catch (Exception e) {
                    // closed by the test
                }
            });
            acceptor.setDaemon(true);
            acceptor.start();

            Client client = RESTSail.applyTimeouts(ClientBuilder.newBuilder(), config).build();
            long start = System.currentTimeMillis();
            try {
                client.target("http://localhost:" + server.getLocalPort() + "/").request().get();
                fail("an unanswered request must time out");
            } catch (ProcessingException e) {
                long elapsed = System.currentTimeMillis() - start;
                assertTrue("times out with a socket timeout: " + e, e.getCause() instanceof SocketTimeoutException);
                assertTrue("after about the read timeout, took " + elapsed + "ms", elapsed < 5_000);
            } finally {
                client.close();
            }
        }
    }

    @Test
    public void timeoutsRoundTripThroughTheRepositoryConfig() throws Exception {
        RESTSailConfig config = new RESTSailConfig();
        config.setConnectTimeout(2_000);
        config.setReadTimeout(15_000);

        Model model = new LinkedHashModel();
        Resource implNode = config.export(model);
        assertTrue(model.contains(implNode, MpRepositoryVocabulary.READ_TIMEOUT, null));

        RESTSailConfig parsed = new RESTSailConfig();
        parsed.parse(model, implNode);
        assertEquals(Integer.valueOf(2_000), parsed.getConnectTimeout());
        assertEquals(Integer.valueOf(15_000), parsed.getReadTimeout());
    }

    @Test
    public void negativeTimeoutIsRejectedWithAClearMessage() {
        RESTSailConfig config = new RESTSailConfig();
        config.setReadTimeout(1_000);
        Model model = new LinkedHashModel();
        Resource implNode = config.export(model);
        model.remove(implNode, MpRepositoryVocabulary.READ_TIMEOUT, null);
        model.add(implNode, MpRepositoryVocabulary.READ_TIMEOUT, SimpleValueFactory.getInstance().createLiteral(-1));

        try {
            new RESTSailConfig().parse(model, implNode);
            fail("a negative timeout must be rejected");
        } catch (SailConfigException e) {
            assertTrue(e.getMessage(), e.getMessage().contains("readTimeout"));
            assertTrue(e.getMessage(), e.getMessage().contains("0 (no limit)"));
        }
    }

    @Test
    public void timeoutsAreUnsetByDefault() {
        RESTSailConfig config = new RESTSailConfig();
        assertNull(config.getConnectTimeout());
        assertNull(config.getReadTimeout());
        // the sail then applies its defaults rather than waiting indefinitely
        assertTrue(RESTSail.DEFAULT_CONNECT_TIMEOUT > 0);
        assertTrue(RESTSail.DEFAULT_READ_TIMEOUT > 0);
    }
}
