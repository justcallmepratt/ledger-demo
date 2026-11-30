package dev.justcallmepratt.ledger.api;

import dev.justcallmepratt.ledger.app.AccountService;
import dev.justcallmepratt.ledger.app.AccountService.CreateResult;
import dev.justcallmepratt.ledger.app.ActivityService;
import dev.justcallmepratt.ledger.app.ReconciliationReport;
import dev.justcallmepratt.ledger.app.ReconciliationService;
import dev.justcallmepratt.ledger.app.TransferService;
import dev.justcallmepratt.ledger.config.ResourceServerSecurityConfig;
import dev.justcallmepratt.ledger.config.SecurityConfig;
import dev.justcallmepratt.ledger.events.ActivityBroadcaster;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The {@code secure} profile: 401 without a valid token, 403 with a token that lacks the scope,
 * 200/201 with it. Scopes arrive as {@code SCOPE_*} authorities, as Spring maps the {@code scope} claim.
 */
@WebMvcTest({AccountController.class, TransferController.class, ActivityController.class,
        ReconciliationController.class})
@Import({SecurityConfig.class, ResourceServerSecurityConfig.class})
@ActiveProfiles("secure")
class ResourceServerSecurityTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder jwtDecoder;
    @MockitoBean AccountService accounts;
    @MockitoBean TransferService transfers;
    @MockitoBean ActivityService activity;
    @MockitoBean ActivityBroadcaster broadcaster;
    @MockitoBean ReconciliationService reconciliation;

    private final UUID id = UUID.randomUUID();

    private static RequestPostProcessor scope(String... scopes) {
        return jwt().authorities(java.util.Arrays.stream(scopes)
                .map(s -> new SimpleGrantedAuthority("SCOPE_" + s)).toList());
    }

    @BeforeEach
    void stubServices() {
        when(accounts.get(any())).thenReturn(Samples.account(id));
        when(accounts.create(any())).thenReturn(new CreateResult(Samples.account(id), true));
        when(activity.latest(50)).thenReturn(List.of());
        when(reconciliation.run()).thenReturn(new ReconciliationReport(Instant.parse("2026-11-26T08:00:00Z"), true,
                List.of(), List.of()));
    }

    private String accountBody() {
        return "{\"id\":\"" + id + "\",\"ledger\":840,\"code\":1,\"name\":\"Alice wallet\"}";
    }

    @Test
    void noTokenIs401WithABearerChallenge() throws Exception {
        mvc.perform(get("/api/v1/accounts/" + id))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate", org.hamcrest.Matchers.startsWith("Bearer")));
        mvc.perform(post("/api/v1/accounts").contentType(MediaType.APPLICATION_JSON).content(accountBody()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void anInvalidTokenIs401() throws Exception {
        when(jwtDecoder.decode("forged")).thenThrow(new BadJwtException("signature check failed"));

        mvc.perform(get("/api/v1/accounts/" + id).header("Authorization", "Bearer forged"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void readScopeAllowsReadsAndNotWrites() throws Exception {
        mvc.perform(get("/api/v1/accounts/" + id).with(scope("ledger.read"))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/activity").with(scope("ledger.read"))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/reconciliation").with(scope("ledger.read"))).andExpect(status().isOk());
        mvc.perform(post("/api/v1/accounts").with(scope("ledger.read")).contentType(MediaType.APPLICATION_JSON)
                        .content(accountBody()))
                .andExpect(status().isForbidden());
    }

    @Test
    void writeScopeAllowsWritesAndNotReads() throws Exception {
        mvc.perform(post("/api/v1/accounts").with(scope("ledger.write")).contentType(MediaType.APPLICATION_JSON)
                        .content(accountBody()))
                .andExpect(status().isCreated());
        mvc.perform(get("/api/v1/accounts/" + id).with(scope("ledger.write"))).andExpect(status().isForbidden());
    }

    @Test
    void bothScopesAllowBoth() throws Exception {
        mvc.perform(get("/api/v1/accounts/" + id).with(scope("ledger.read", "ledger.write")))
                .andExpect(status().isOk());
        mvc.perform(post("/api/v1/accounts").with(scope("ledger.read", "ledger.write"))
                        .contentType(MediaType.APPLICATION_JSON).content(accountBody()))
                .andExpect(status().isCreated());
    }

    @Test
    void aTokenWithOnlyUnrelatedScopesIs403() throws Exception {
        mvc.perform(get("/api/v1/accounts/" + id).with(scope("profile", "email"))).andExpect(status().isForbidden());
    }

    @Test
    void probesAndScrapersNeedNoTokenAndEverythingElseIsDenied() throws Exception {
        // not served by this slice, so 404 means "past security"; a 401 would mean it was blocked
        mvc.perform(get("/actuator/health/readiness")).andExpect(status().isNotFound());
        mvc.perform(get("/actuator/prometheus")).andExpect(status().isNotFound());
        mvc.perform(get("/actuator/env").with(scope("ledger.read", "ledger.write")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/actuator/env")).andExpect(status().isUnauthorized());
        mvc.perform(get("/admin").with(scope("ledger.read", "ledger.write"))).andExpect(status().isForbidden());
    }
}
