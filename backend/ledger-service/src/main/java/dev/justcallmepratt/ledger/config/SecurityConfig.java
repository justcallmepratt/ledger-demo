package dev.justcallmepratt.ledger.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

/**
 * Security shared by every profile, plus the open chain used when the {@code secure} profile is
 * off (local development, CI and the Angular dashboard as it is today): the API is open,
 * everything else except health/info/prometheus and the API docs is denied, CORS is limited to
 * the web origin, and responses carry security headers. With the {@code secure} profile the open
 * chain is replaced by {@link ResourceServerSecurityConfig}.
 */
@Configuration
public class SecurityConfig {

    /** Settings common to the open and the resource-server chain: stateless JSON API, CORS, headers. */
    static HttpSecurity baseline(HttpSecurity http) throws Exception {
        return http
                // CSRF protection defends cookie-authenticated browser sessions. This API is
                // stateless JSON: no session (STATELESS below), no cookies, no form login or HTTP
                // basic, and credentials are only ever an Authorization bearer token that a
                // cross-site request cannot attach. There is nothing for a forged request to ride
                // on, so CSRF protection does not apply.
                .csrf(AbstractHttpConfigurer::disable)
                .cors(cors -> { })
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .requestCache(AbstractHttpConfigurer::disable)
                .headers(h -> h
                        .referrerPolicy(r -> r.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER)));
    }

    @Bean
    @Profile("!secure")
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        baseline(http)
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers("/api/**").permitAll()
                        .requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/info",
                                "/actuator/prometheus").permitAll()
                        .requestMatchers("/v3/api-docs", "/v3/api-docs/**", "/swagger-ui.html",
                                "/swagger-ui/**").permitAll()
                        .requestMatchers("/error").permitAll()
                        .anyRequest().denyAll());
        return http.build();
    }

    /** Only the configured web origin may call the API from a browser. */
    @Bean
    public CorsConfigurationSource corsConfigurationSource(
            @Value("${ledger.web-origin:http://localhost:4200}") String webOrigin) {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(Arrays.stream(webOrigin.split(",")).map(String::trim)
                .filter(o -> !o.isEmpty()).toList());
        config.setAllowedMethods(List.of("GET", "POST", "OPTIONS"));
        config.setAllowedHeaders(List.of("Content-Type", "Accept", "Last-Event-ID", "Authorization"));
        config.setAllowCredentials(false);
        config.setMaxAge(3600L);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }
}
