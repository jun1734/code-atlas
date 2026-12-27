package demo;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class PoliteGreeterTest {
    @Test
    void capitalizes() {
        Greeter greeter = new PoliteGreeter();
        assertEquals("Hello, Kim", greeter.greet("kim"));
    }
}
