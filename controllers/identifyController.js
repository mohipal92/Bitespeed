const db = require("../config/db");

exports.identifyContact = (req, res) => {
  const { email, phoneNumber } = req.body;

  if (!email && !phoneNumber) {
    return res.status(400).json({ message: "Email or PhoneNumber required" });
  }

  // STEP 1: Find all matching contacts
  const findQuery = `
    SELECT * FROM Contact
    WHERE (email = ? OR phoneNumber = ?)
    AND deletedAt IS NULL
  `;

  db.query(findQuery, [email, phoneNumber], (err, matches) => {
    if (err) return res.status(500).json(err);

    // ✅ CASE 1: No existing contact
    if (matches.length === 0) {
      const insertPrimary = `
        INSERT INTO Contact (email, phoneNumber, linkPrecedence)
        VALUES (?, ?, 'primary')
      `;

      db.query(insertPrimary, [email, phoneNumber], (err, result) => {
        if (err) return res.status(500).json(err);

        return res.json({
          contact: {
            primaryContactId: result.insertId,
            emails: email ? [email] : [],
            phoneNumbers: phoneNumber ? [phoneNumber] : [],
            secondaryContactIds: []
          }
        });
      });
    }

    // ✅ CASE 2: Matches found → handle merging

    // STEP 2: Find all related contacts (including linked ones)
    const ids = matches.map(m => m.linkedId || m.id);

    const uniquePrimaryIds = [...new Set(ids)];

    const fetchAllQuery = `
      SELECT * FROM Contact
      WHERE id IN (?) OR linkedId IN (?)
    `;

    db.query(fetchAllQuery, [uniquePrimaryIds, uniquePrimaryIds], (err, allContacts) => {
      if (err) return res.status(500).json(err);

      // STEP 3: Determine oldest primary
      const primaries = allContacts.filter(c => c.linkPrecedence === "primary");

      primaries.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

      const oldestPrimary = primaries[0];

      // STEP 4: Convert other primaries into secondary
      const otherPrimaries = primaries.slice(1);

      otherPrimaries.forEach(primary => {
        db.query(
          `UPDATE Contact 
           SET linkPrecedence='secondary', linkedId=? 
           WHERE id=?`,
          [oldestPrimary.id, primary.id]
        );

        db.query(
          `UPDATE Contact 
           SET linkedId=? 
           WHERE linkedId=?`,
          [oldestPrimary.id, primary.id]
        );
      });

      // STEP 5: Fetch updated full identity
      const finalQuery = `
        SELECT * FROM Contact
        WHERE id=? OR linkedId=?
      `;

      db.query(finalQuery, [oldestPrimary.id, oldestPrimary.id], (err, finalContacts) => {
        if (err) return res.status(500).json(err);

        let emails = [];
        let phones = [];
        let secondaryIds = [];

        finalContacts.forEach(contact => {
          if (contact.email && !emails.includes(contact.email))
            emails.push(contact.email);

          if (contact.phoneNumber && !phones.includes(contact.phoneNumber))
            phones.push(contact.phoneNumber);

          if (contact.linkPrecedence === "secondary")
            secondaryIds.push(contact.id);
        });

        // STEP 6: If new info → create secondary
        if (
          (email && !emails.includes(email)) ||
          (phoneNumber && !phones.includes(phoneNumber))
        ) {
          db.query(
            `INSERT INTO Contact (email, phoneNumber, linkedId, linkPrecedence)
             VALUES (?, ?, ?, 'secondary')`,
            [email, phoneNumber, oldestPrimary.id]
          );

          if (email && !emails.includes(email)) emails.push(email);
          if (phoneNumber && !phones.includes(phoneNumber)) phones.push(phoneNumber);
        }

        return res.json({
          contact: {
            primaryContactId: oldestPrimary.id,
            emails,
            phoneNumbers: phones,
            secondaryContactIds: secondaryIds
          }
        });
      });
    });
  });
};