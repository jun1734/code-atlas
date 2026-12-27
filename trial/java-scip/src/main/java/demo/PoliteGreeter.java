package demo;

import org.apache.commons.lang3.StringUtils;

public class PoliteGreeter implements Greeter {
    @Override
    public String greet(String name) {
        return "Hello, " + StringUtils.capitalize(name);
    }

    public String greet(String first, String last) {
        return greet(first + " " + last);
    }
}
