-- Reference data only; creates neither accounts nor grants. Run on the approved synthetic schema.
INSERT INTO Role (code)
VALUES ('administrator'), ('manager'), ('dispatcher'), ('support_agent'), ('engineer'), ('customer')
ON DUPLICATE KEY UPDATE id = id;
